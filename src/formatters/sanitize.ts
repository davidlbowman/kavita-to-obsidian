/**
 * Pure text sanitization functions for cleaning annotation content.
 *
 * Handles HTML entity decoding, HTML tag stripping, and Quill delta
 * JSON extraction for Kavita annotation fields.
 *
 * @module
 */
import { identity, Option, Predicate, Schema } from "effect";
import type { Annotation } from "../schemas.js";

const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
	["amp", "&"],
	["lt", "<"],
	["gt", ">"],
	["quot", '"'],
	["apos", "'"],
	["nbsp", " "],
	["mdash", "\u2014"],
	["ndash", "\u2013"],
	["hellip", "\u2026"],
	["rsquo", "\u2019"],
	["lsquo", "\u2018"],
	["rdquo", "\u201D"],
	["ldquo", "\u201C"],
]);

const ENTITY = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi;
const MAX_CODE_POINT = 0x10ffff;

/**
 * Decode HTML entities in a string to their character equivalents.
 *
 * Supports named entities (e.g. `&amp;`, `&rsquo;`), numeric decimal
 * entities (e.g. `&#39;`), and hexadecimal entities (e.g. `&#x27;`),
 * including ones beyond the basic plane such as emoji. Each entity is decoded
 * once, and anything unrecognized is left as written.
 *
 * @since 1.2.0
 * @category Sanitize
 */
export const decodeHtmlEntities = (text: string): string =>
	text.replace(
		ENTITY,
		(entity, decimal?: string, hex?: string, name?: string) => {
			if (name !== undefined) return NAMED_ENTITIES.get(name) ?? entity;
			const code =
				decimal === undefined
					? Number.parseInt(hex ?? "", 16)
					: Number.parseInt(decimal, 10);
			return code <= MAX_CODE_POINT ? String.fromCodePoint(code) : entity;
		},
	);

/**
 * Remove all HTML tags from a string, preserving inner text content.
 *
 * Handles both paired tags (e.g. `<em>text</em>`) and self-closing
 * tags (e.g. `<br/>`, `<br />`).
 *
 * @since 1.2.0
 * @category Sanitize
 */
export const stripHtmlTags = (text: string): string =>
	text.replace(/<[^>]*>/g, "");

const QuillDelta = Schema.fromJsonString(
	Schema.Struct({
		ops: Schema.Array(
			Schema.Struct({ insert: Schema.optionalKey(Schema.Unknown) }),
		),
	}),
);

const decodeQuillDelta = Schema.decodeUnknownOption(QuillDelta);

/**
 * Extract plain text from a Quill delta JSON string.
 *
 * If the input is valid JSON with an `ops` array, concatenates all
 * string `insert` values and trims trailing newlines. Non-string
 * inserts (images, embeds) are skipped.
 *
 * Returns the original string unchanged if it is not valid Quill
 * delta JSON.
 *
 * @since 1.2.0
 * @category Sanitize
 */
export const extractTextFromQuillDelta = (text: string): string =>
	Option.match(decodeQuillDelta(text), {
		onNone: () => text,
		onSome: ({ ops }) =>
			ops
				.map((op) => op.insert)
				.filter(Predicate.isString)
				.join("")
				.replace(/\n+$/, ""),
	});

/**
 * The annotation fields `resolveComment` reads.
 *
 * @since 1.2.0
 * @category Sanitize
 */
export type CommentFields = Pick<
	Annotation,
	"comment" | "commentHtml" | "commentPlainText"
>;

const usable = (
	field: string | null,
	toText: (raw: string) => string,
): string | undefined => {
	const raw = field?.trim() ?? "";
	if (raw === "" || raw === "{}") return undefined;
	return decodeHtmlEntities(toText(raw)).trim() || undefined;
};

/**
 * Resolve the best available comment text from an annotation's comment fields.
 *
 * Uses a fallback chain: `commentPlainText` (preferred), then `commentHtml`
 * (with tags stripped and entities decoded), then `comment` (with Quill delta
 * extraction and entity decoding). Returns `null` if no usable text is found.
 *
 * @since 1.2.0
 * @category Sanitize
 */
export const resolveComment = (annotation: CommentFields): string | null =>
	usable(annotation.commentPlainText, identity) ??
	usable(annotation.commentHtml, stripHtmlTags) ??
	usable(annotation.comment, extractTextFromQuillDelta) ??
	null;
