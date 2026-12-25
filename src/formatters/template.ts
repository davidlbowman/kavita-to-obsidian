/**
 * Pure template engine with Mustache-like syntax for formatting annotations.
 *
 * A template is compiled once into a render function, so rendering thousands
 * of highlights never re-parses it.
 *
 * @module
 */
import { Result } from "effect";

/**
 * The values a template can reference.
 *
 * @since 2.0.0
 * @category Template
 */
export type TemplateContext = Readonly<Record<string, string | number>>;

type Render = (context: TemplateContext) => string;

const TOKEN = /\{\{(?:#if\s+(\w+)|(\/if)|(\w+))\}\}/g;

const join =
	(parts: ReadonlyArray<Render>): Render =>
	(context) =>
		parts.reduce((text, part) => text + part(context), "");

const compile = (template: string): Result.Result<Render, string> => {
	const root: Array<Render> = [];
	const open: Array<{
		readonly variable: string;
		readonly parts: Array<Render>;
	}> = [];
	const parts = () => open.at(-1)?.parts ?? root;
	let end = 0;

	for (const match of template.matchAll(TOKEN)) {
		const [token, condition, close, variable] = match;
		const text = template.slice(end, match.index);
		if (text !== "") parts().push(() => text);
		end = match.index + token.length;

		if (condition !== undefined) {
			open.push({ variable: condition, parts: [] });
		} else if (close !== undefined) {
			const block = open.pop();
			if (block === undefined) {
				return Result.fail("Unexpected {{/if}} without matching {{#if}}");
			}
			const body = join(block.parts);
			parts().push((context) => (context[block.variable] ? body(context) : ""));
		} else if (variable !== undefined) {
			parts().push((context) => String(context[variable] ?? ""));
		}
	}

	if (open.length > 0) {
		return Result.fail(
			`Unclosed {{#if}} block: ${open.length} opening tag(s) without matching {{/if}}`,
		);
	}
	const tail = template.slice(end);
	root.push(() => tail);
	const body = join(root);
	return Result.succeed((context) =>
		body(context)
			.replace(/\n{3,}/g, "\n\n")
			.replace(/^\n+|\n+$/g, ""),
	);
};

let cached: readonly [string, Result.Result<Render, string>] | undefined;

const compiled = (template: string): Result.Result<Render, string> => {
	if (cached?.[0] !== template) cached = [template, compile(template)];
	return cached[1];
};

/**
 * Validate template syntax by checking that all `{{#if}}` blocks have matching `{{/if}}` closers.
 *
 * @since 1.2.0
 * @category Template
 */
export const validateTemplate = (
	template: string,
): Result.Result<void, string> =>
	Result.map(compiled(template), () => undefined);

/**
 * Render a Mustache-like template with the given context.
 *
 * Supports `{{variable}}` interpolation and `{{#if variable}}...{{/if}}` conditional blocks.
 * Missing variables are replaced with empty strings. Malformed templates render as an
 * empty string.
 *
 * @since 1.2.0
 * @category Template
 */
export const renderTemplate = (
	template: string,
	context: TemplateContext,
): string => {
	const render = compiled(template);
	return Result.isSuccess(render) ? render.success(context) : "";
};
