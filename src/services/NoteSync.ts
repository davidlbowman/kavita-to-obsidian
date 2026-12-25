/**
 * Sync Kavita highlights into notes: one note per book, or one single note.
 *
 * @module
 */
import { Context, Effect, Layer, Option } from "effect";
import { normalizePath } from "obsidian";
import type {
	KavitaError,
	ObsidianFolderError,
	ObsidianWriteError,
} from "../errors.js";
import { bookNote } from "../formatters/bookNote.js";
import { visibleCount } from "../formatters/highlight.js";
import { libraryBase } from "../formatters/library.js";
import {
	mergeNote,
	type NoteContent,
	syncedHighlightIds,
} from "../formatters/note.js";
import {
	buildBookPath,
	buildCoverPath,
	buildLibraryPath,
	buildSeriesPath,
	COVERS_FOLDER,
	sanitizePathSegment,
} from "../formatters/paths.js";
import { singleNote } from "../formatters/singleNote.js";
import type { Book, BookNoteRef, SyncSummary } from "../schemas.js";
import { loadChapterInfo, toBooks } from "./ChapterCatalog.js";
import { KAVITA_CONCURRENCY, KavitaClient } from "./KavitaClient.js";
import { ObsidianVault, type WriteOutcome } from "./ObsidianVault.js";
import { PluginConfig } from "./PluginConfig.js";
import { SyncProgress } from "./SyncProgress.js";

const COVER_EXTENSIONS = ["png", "jpg", "webp", "gif"];

const parentFolder = (path: string): string =>
	path.split("/").slice(0, -1).join("/");

const isInside = (folder: string) => (path: string) =>
	path.startsWith(`${folder}/`);

const noteTitle = (ref: BookNoteRef): string =>
	ref.title ??
	(ref.path.split("/").at(-1) ?? "")
		.replace(/\.md$/, "")
		.replace(/ \(ch-\d+\)$/, "");

const folderName = (path: string): string =>
	path.split("/").slice(-2, -1)[0] ?? "";

const sameServer = (url: string | undefined, server: URL): boolean =>
	url !== undefined &&
	URL.canParse(url) &&
	new URL(url).origin === server.origin;

/**
 * The existing note for a book, if any.
 *
 * A note is the same book when it carries the same Kavita chapter id and the
 * same date Kavita added the book. Chapter ids alone are reused when a
 * library is rebuilt or a different server is used, so they never match on
 * their own. Failing that, an unclaimed note with the book's title (in the
 * book's series folder, or with its chapter id) is adopted, which upgrades
 * notes from older versions and follows a book through a library rebuild.
 *
 * @since 2.0.0
 * @category Note Sync
 */
export const findBookNote = (
	refs: ReadonlyArray<BookNoteRef>,
	claimed: ReadonlySet<string>,
	book: Book,
): BookNoteRef | undefined => {
	const open = refs.filter((ref) => !claimed.has(ref.path));
	const exact = open.find(
		(ref) =>
			book.added !== "" &&
			ref.chapterId === book.chapterId &&
			ref.added === book.added,
	);
	if (exact !== undefined) return exact;
	const titles = new Set([book.bookTitle, sanitizePathSegment(book.bookTitle)]);
	return open.find(
		(ref) =>
			titles.has(noteTitle(ref)) &&
			(ref.chapterId === book.chapterId ||
				folderName(ref.path) === sanitizePathSegment(book.seriesName)),
	);
};

interface NoteWrite {
	readonly outcome: WriteOutcome | "unchanged";
	readonly newHighlights: number;
}

const count = (
	writes: ReadonlyArray<NoteWrite>,
	outcome: NoteWrite["outcome"],
) => writes.filter((write) => write.outcome === outcome).length;

/**
 * Writes Kavita highlights into the vault in the configured layout.
 *
 * @since 2.0.0
 * @category Services
 */
export class NoteSync extends Context.Service<
	NoteSync,
	{
		readonly sync: Effect.Effect<
			SyncSummary,
			KavitaError | ObsidianWriteError | ObsidianFolderError
		>;
	}
>()("kavita-to-obsidian/NoteSync") {
	/**
	 * Requires `KavitaClient`, `ObsidianVault`, and `PluginConfig`.
	 *
	 * @since 2.0.0
	 * @category Layers
	 */
	static readonly layerNoDeps = Layer.effect(
		NoteSync,
		Effect.gen(function* () {
			const kavita = yield* KavitaClient;
			const vault = yield* ObsidianVault;
			const config = yield* PluginConfig;
			const root = normalizePath(config.rootFolderName);

			const writeNote = Effect.fnUntraced(function* (
				path: string,
				content: NoteContent,
			) {
				const existing = Option.getOrUndefined(yield* vault.readText(path));
				const text = mergeNote(existing, content);
				if (existing === text) {
					const unchanged: NoteWrite = {
						outcome: "unchanged",
						newHighlights: 0,
					};
					return unchanged;
				}
				const before = syncedHighlightIds(existing ?? "");
				const write: NoteWrite = {
					outcome: yield* vault.writeText(path, text),
					newHighlights: [...syncedHighlightIds(text)].filter(
						(id) => !before.has(id),
					).length,
				};
				return write;
			});

			const loadBooks = Effect.gen(function* () {
				const progress = yield* SyncProgress;
				yield* progress.report("Getting your highlights…");
				const annotations = yield* kavita.annotations;
				yield* progress.report("Looking up book details…");
				const catalog = yield* loadChapterInfo(
					kavita,
					annotations.map((a) => a.seriesId),
				);
				return toBooks(annotations, catalog);
			});

			const summarize = (
				books: ReadonlyArray<Book>,
				writes: ReadonlyArray<NoteWrite>,
				notesDeleted: number,
				openPath: string,
			): SyncSummary => ({
				highlights: books.reduce(
					(sum, book) => sum + visibleCount(book.annotations, config),
					0,
				),
				newHighlights: writes.reduce((sum, w) => sum + w.newHighlights, 0),
				books: books.length,
				notesCreated: count(writes, "created"),
				notesUpdated: count(writes, "updated"),
				notesUnchanged: count(writes, "unchanged"),
				notesDeleted,
				openPath,
			});

			const savedCover = (book: Book): string | undefined =>
				COVER_EXTENSIONS.map((extension) =>
					buildCoverPath(root, book.chapterId, extension),
				).find((path) => vault.has(path));

			const downloadCover = (book: Book) =>
				Effect.gen(function* () {
					const image = yield* kavita.cover(book.chapterId);
					if (Option.isNone(image)) return undefined;
					const path = buildCoverPath(
						root,
						book.chapterId,
						image.value.extension,
					);
					yield* vault.writeBinaryIfMissing(path, image.value.data);
					return path;
				}).pipe(
					Effect.catch((error) =>
						Effect.logWarning(`No cover for "${book.bookTitle}"`, error).pipe(
							Effect.as(undefined),
						),
					),
				);

			const loadCovers = Effect.fn("NoteSync.loadCovers")(function* (
				books: ReadonlyArray<Book>,
			) {
				const covers = new Map<number, string>();
				const missing: Array<Book> = [];
				for (const book of books) {
					const path = savedCover(book);
					if (path === undefined) missing.push(book);
					else covers.set(book.chapterId, path);
				}
				if (missing.length === 0) return covers;
				yield* (yield* SyncProgress).report(
					`Getting ${missing.length === 1 ? "a cover" : `${missing.length} covers`}…`,
				);
				yield* vault
					.ensureFolder(normalizePath(`${root}/${COVERS_FOLDER}`))
					.pipe(
						Effect.andThen(
							Effect.forEach(
								missing,
								(book) =>
									Effect.map(downloadCover(book), (path) => {
										if (path !== undefined) covers.set(book.chapterId, path);
									}),
								{ concurrency: KAVITA_CONCURRENCY, discard: true },
							),
						),
						Effect.catch((error) =>
							Effect.logWarning("Skipping covers", error),
						),
					);
				return covers;
			});

			const trashOrphans = Effect.fn("NoteSync.trashOrphans")(function* (
				orphans: ReadonlyArray<string>,
			) {
				yield* Effect.forEach(orphans, (path) => vault.trashFile(path), {
					discard: true,
				});
				const folders = [...new Set(orphans.map(parentFolder))].filter(
					(folder) => folder !== root && folder !== "",
				);
				yield* Effect.forEach(
					folders,
					(folder) => vault.trashFolderIfEmpty(folder),
					{ discard: true },
				);
			});

			const syncBooks = Effect.gen(function* () {
				const progress = yield* SyncProgress;
				const books = yield* loadBooks;
				yield* vault.ensureFolder(root);
				const covers = config.downloadCovers
					? yield* loadCovers(books)
					: new Map<number, string>();
				const refs = yield* vault.bookNotes(root);
				const claimed = new Set<string>();
				const writes: Array<NoteWrite> = [];

				for (const [index, book] of books.entries()) {
					yield* progress.report(
						`Writing ${index + 1} of ${books.length}: ${book.bookTitle}`,
					);
					let path = findBookNote(refs, claimed, book)?.path;
					if (path === undefined) {
						const plain = buildBookPath(root, book.seriesName, book.bookTitle);
						path =
							claimed.has(plain) || vault.has(plain)
								? buildBookPath(
										root,
										book.seriesName,
										book.bookTitle,
										book.chapterId,
									)
								: plain;
						yield* vault.ensureFolder(buildSeriesPath(root, book.seriesName));
					}
					claimed.add(path);
					writes.push(
						yield* writeNote(
							path,
							bookNote(
								book,
								config,
								config.kavitaUrl,
								covers.get(book.chapterId),
							),
						),
					);
				}

				const orphans =
					config.deleteOrphanedFiles && books.length > 0
						? refs
								.filter(
									(ref) =>
										!claimed.has(ref.path) &&
										ref.added !== undefined &&
										sameServer(ref.url, config.kavitaUrl),
								)
								.map((ref) => ref.path)
								.filter(isInside(root))
						: [];
				yield* trashOrphans(orphans);

				const library = buildLibraryPath(root);
				if (config.createLibraryView && !vault.has(library)) {
					yield* vault.writeText(library, libraryBase(root));
				}

				const [first = root] = claimed;
				return summarize(
					books,
					writes,
					orphans.length,
					config.createLibraryView ? library : first,
				);
			});

			const syncSingle = Effect.gen(function* () {
				const progress = yield* SyncProgress;
				const books = yield* loadBooks;
				yield* progress.report("Writing your highlights note…");
				const path = normalizePath(config.outputPath);
				const parent = parentFolder(path);
				if (parent !== "") yield* vault.ensureFolder(parent);
				const write = yield* writeNote(
					path,
					singleNote(books, config, config.kavitaUrl),
				);
				return summarize(books, [write], 0, path);
			});

			return NoteSync.of({
				sync: (config.exportMode === "single-file"
					? syncSingle
					: syncBooks
				).pipe(Effect.withSpan("NoteSync.sync")),
			});
		}),
	);
}
