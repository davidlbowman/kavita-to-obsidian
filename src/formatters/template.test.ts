/**
 * Tests for the Mustache-like annotation template engine.
 *
 * @module
 */
import { describe, expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { DEFAULT_ANNOTATION_TEMPLATE } from "../schemas.js";
import { renderTemplate, validateTemplate } from "./template.js";

const NoBraces = Schema.String.pipe(
	Schema.check(Schema.makeFilter((s: string) => !/[{}\n]/.test(s))),
);

describe("validateTemplate", () => {
	it("accepts templates with balanced or no blocks", () => {
		expect(Result.isSuccess(validateTemplate("{{a}}"))).toBe(true);
		expect(
			Result.isSuccess(validateTemplate("{{#if a}}x{{#if b}}y{{/if}}{{/if}}")),
		).toBe(true);
		expect(
			Result.isSuccess(validateTemplate(DEFAULT_ANNOTATION_TEMPLATE)),
		).toBe(true);
	});

	it("rejects unclosed blocks with a count", () => {
		const result = validateTemplate("{{#if a}}{{#if b}}x{{/if}}");
		expect(result).toStrictEqual(
			Result.fail(
				"Unclosed {{#if}} block: 1 opening tag(s) without matching {{/if}}",
			),
		);
	});

	it("rejects a closing tag before its opener", () => {
		const result = validateTemplate("{{/if}}{{#if a}}");
		expect(result).toStrictEqual(
			Result.fail("Unexpected {{/if}} without matching {{#if}}"),
		);
	});
});

describe("renderTemplate", () => {
	it("interpolates variables and stringifies numbers", () => {
		expect(
			renderTemplate("{{a}} and {{b}} on page {{n}}", {
				a: "x",
				b: "y",
				n: 7,
			}),
		).toBe("x and y on page 7");
	});

	it("replaces missing variables with empty strings", () => {
		expect(renderTemplate("[{{missing}}]", {})).toBe("[]");
	});

	it("keeps truthy blocks and drops falsy ones", () => {
		expect(renderTemplate("{{#if a}}yes{{/if}}", { a: "v" })).toBe("yes");
		expect(renderTemplate("{{#if a}}yes{{/if}}", { a: "" })).toBe("");
		expect(renderTemplate("{{#if a}}yes{{/if}}", { a: 0 })).toBe("");
		expect(renderTemplate("{{#if a}}yes{{/if}}", {})).toBe("");
	});

	it("resolves nested conditionals", () => {
		const template = "{{#if a}}A{{#if b}}B{{/if}}{{#if c}}C{{/if}}{{/if}}";
		expect(renderTemplate(template, { a: 1, b: 1, c: "" })).toBe("AB");
		expect(renderTemplate(template, { a: "", b: 1, c: 1 })).toBe("");
	});

	it("handles sibling blocks", () => {
		expect(
			renderTemplate("{{#if a}}A{{/if}}-{{#if b}}B{{/if}}", { a: 1, b: 1 }),
		).toBe("A-B");
	});

	it("renders malformed templates as an empty string", () => {
		expect(renderTemplate("{{#if a}}open", { a: 1 })).toBe("");
		expect(renderTemplate("{{/if}}", {})).toBe("");
	});

	it("treats unknown or malformed tags as plain text", () => {
		expect(renderTemplate("{{#if a-b}}x {{ a }} {{}}", { a: 1 })).toBe(
			"{{#if a-b}}x {{ a }} {{}}",
		);
	});

	it("accepts any whitespace after #if", () => {
		expect(
			renderTemplate("{{#if\ta}}A{{#if  b}}B{{/if}}{{/if}}", { a: 1 }),
		).toBe("A");
	});

	it("never expands template syntax that arrives inside a value", () => {
		expect(
			renderTemplate("{{a}}", { a: "{{b}}{{#if b}}x{{/if}}", b: "no" }),
		).toBe("{{b}}{{#if b}}x{{/if}}");
	});

	it("renders alternating templates correctly", () => {
		const context = { a: "A", b: "B" };
		for (let round = 0; round < 3; round++) {
			expect(renderTemplate("{{a}}", context)).toBe("A");
			expect(renderTemplate("{{b}}", context)).toBe("B");
			expect(renderTemplate("{{#if a}}", context)).toBe("");
		}
	});

	it("collapses runs of blank lines and trims outer newlines", () => {
		expect(renderTemplate("\n\na\n\n\n\nb\n\n", {})).toBe("a\n\nb");
	});

	it("renders the default template fully", () => {
		expect(
			renderTemplate(DEFAULT_ANNOTATION_TEMPLATE, {
				callout: "kavita-cyan",
				fold: "",
				location: "Page 3",
				link: "https://kavita.example.com/x",
				quote: "> quote",
				comment: "note",
				commentQuote: "note",
			}),
		).toBe(
			"> [!kavita-cyan] [Page 3](https://kavita.example.com/x)\n> quote\n>\n> **Note:** note",
		);
	});

	it("omits the note from the default template when there is none", () => {
		expect(
			renderTemplate(DEFAULT_ANNOTATION_TEMPLATE, {
				callout: "quote",
				fold: "-",
				location: "Spoiler · Page 3",
				link: "u",
				quote: "> quote",
				comment: "",
			}),
		).toBe("> [!quote]- [Spoiler · Page 3](u)\n> quote");
	});

	it.prop(
		"leaves brace-free single-line text untouched",
		[NoBraces],
		([text]) => {
			expect(renderTemplate(text, {})).toBe(text);
		},
	);
});
