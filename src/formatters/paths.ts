/**
 * Path sanitization utilities for hierarchical folder structure.
 *
 * @module
 */
import { normalizePath } from "obsidian";

const WINDOWS_RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

/**
 * Sanitize a string for use as a file or folder name.
 *
 * Handles:
 * - Invalid characters: < > : " / \ | ? *
 * - Windows reserved names: CON, PRN, AUX, NUL, COM1-9, LPT1-9
 * - Whitespace normalization
 * - Length limits (200 chars to leave room for path)
 * - Empty strings
 *
 * @since 1.1.0
 * @category Path Utilities
 */
export const sanitizePathSegment = (name: string): string => {
	const sanitized = name
		.replace(/[<>:"/\\|?*]/g, "-")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 200);
	if (sanitized === "") return "Untitled";
	return WINDOWS_RESERVED.test(sanitized) ? `${sanitized}_` : sanitized;
};

/**
 * Build a folder path for a series.
 *
 * @since 1.1.0
 * @category Path Utilities
 */
export const buildSeriesPath = (
	rootFolder: string,
	seriesName: string,
): string => normalizePath(`${rootFolder}/${sanitizePathSegment(seriesName)}`);

/**
 * Build a note path from root folder, series name, and book title.
 *
 * Pass the chapter id to get the alternative path used when another note
 * already sits at the plain one.
 *
 * @since 1.1.0
 * @category Path Utilities
 */
export const buildBookPath = (
	rootFolder: string,
	seriesName: string,
	bookTitle: string,
	chapterId?: number,
): string => {
	const suffix = chapterId === undefined ? "" : ` (ch-${chapterId})`;
	return normalizePath(
		`${buildSeriesPath(rootFolder, seriesName)}/${sanitizePathSegment(bookTitle)}${suffix}.md`,
	);
};

/**
 * Folder, inside the root folder, that holds downloaded book covers.
 *
 * @since 2.0.0
 * @category Path Utilities
 */
export const COVERS_FOLDER = "Covers";

/**
 * Vault path for a book's cover image.
 *
 * @since 2.0.0
 * @category Path Utilities
 */
export const buildCoverPath = (
	rootFolder: string,
	chapterId: number,
	extension: string,
): string =>
	normalizePath(`${rootFolder}/${COVERS_FOLDER}/${chapterId}.${extension}`);

/**
 * Vault path for the generated library view.
 *
 * @since 2.0.0
 * @category Path Utilities
 */
export const buildLibraryPath = (rootFolder: string): string =>
	normalizePath(`${rootFolder}/Library.base`);
