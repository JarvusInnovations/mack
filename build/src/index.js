"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.markdownToBlocks = void 0;
const he_1 = require("he");
const internal_1 = require("./parser/internal");
const marked_1 = require("marked");
/**
 * Parses Markdown content into Slack BlockKit Blocks.
 * - Supports headings (all Markdown heading levels are treated as the single Slack header block)
 * - Supports numbered lists, bulleted lists, to-do lists
 * - Supports italics, bold, strikethrough, inline code, hyperlinks
 * - Supports images
 * - Supports thematic breaks / dividers
 *
 * Per Slack limitations, these markdown attributes are not completely supported:
 * - Tables: rendered as native Slack table blocks (alignment preserved, one table per message)
 * - Block quotes (limited functionality; does not support lists, headings, or images within the block quote)
 *
 * Supports GitHub-flavoured Markdown.
 *
 * @param body any Markdown or GFM content
 * @param options options to configure the parser
 */
async function markdownToBlocks(body, options = {}) {
    // Tokens carry the text the reader should see, never Slack escapes. Escaping depends on where
    // the text lands, so it happens at emission (see parser/internal.ts): `mrkdwn` text objects get
    // `&`, `<`, `>` escaped once; rich_text elements, plain_text and raw_text get the text as is.
    // https://docs.slack.dev/messaging/formatting-message-text#escaping
    // mangle off: marked scrambles autolinked email addresses into random HTML entities,
    // which Slack shows literally
    const lexer = new marked_1.marked.Lexer({ ...marked_1.marked.defaults, mangle: false });
    const tokenizer = lexer
        .tokenizer;
    const inlineTextRule = tokenizer.rules.inline.text;
    const escapeRule = tokenizer.rules.inline.escape;
    // Prose follows CommonMark: entity references (`&amp;`, `&#39;`) mean the character.
    const decodeEntities = (src) => he_1.decode(src, { isAttributeValue: false, strict: false });
    tokenizer.inlineText = (src) => {
        const cap = inlineTextRule.exec(src);
        if (!cap)
            return false;
        return {
            type: 'text',
            raw: cap[0],
            text: decodeEntities(cap[0]),
        };
    };
    // A backslash escape (`\<`, `\*`) is the character itself. marked HTML-escapes it into an
    // `escape` token that no emitter handled, so it was dropped.
    tokenizer.escape = (src) => {
        const cap = escapeRule.exec(src);
        if (!cap)
            return false;
        return { type: 'text', raw: cap[0], text: cap[1] };
    };
    // marked HTML-escapes autolinks (`<https://…>`, bare URLs, addresses); undo that so the
    // emitters escape exactly once.
    for (const name of ['autolink', 'url']) {
        const original = tokenizer[name].bind(tokenizer);
        tokenizer[name] = (src, mangle) => {
            const token = original(src, mangle);
            if (!token)
                return token;
            token.href = decodeEntities(token.href);
            token.text = decodeEntities(token.text);
            for (const child of token.tokens) {
                child.text = decodeEntities(child.text);
                child.raw = child.text;
            }
            return token;
        };
    }
    const codespanRule = /^(?:\*{1,2})?(`+)([^`]|[^`][\s\S]*?[^`])\1(?!\*)(?:\*{1,2})?/;
    tokenizer.codespan = (src) => {
        const cap = codespanRule.exec(src);
        if (!cap)
            return false;
        let text = cap[2].replace(/\n/g, ' ');
        const hasNonSpaceChars = /[^ ]/.test(text);
        const hasSpaceCharsOnBothEnds = /^ /.test(text) && / $/.test(text);
        if (hasNonSpaceChars && hasSpaceCharsOnBothEnds) {
            text = text.substring(1, text.length - 1);
        }
        // Code is literal (CommonMark): `&amp;` inside backticks is the five characters.
        return {
            type: 'codespan',
            raw: cap[0],
            text,
        };
    };
    const tokens = lexer.lex(body);
    return internal_1.parseBlocks(tokens, options);
}
exports.markdownToBlocks = markdownToBlocks;
//# sourceMappingURL=index.js.map