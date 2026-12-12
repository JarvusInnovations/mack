import type {KnownBlock} from '@slack/types';
import {decode} from 'he';
import {parseBlocks} from './parser/internal';
import type {ParsingOptions} from './types';
import {marked} from 'marked';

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
export async function markdownToBlocks(
  body: string,
  options: ParsingOptions = {}
): Promise<KnownBlock[]> {
  // Tokens carry the text the reader should see, never Slack escapes. Escaping depends on where
  // the text lands, so it happens at emission (see parser/internal.ts): `mrkdwn` text objects get
  // `&`, `<`, `>` escaped once; rich_text elements, plain_text and raw_text get the text as is.
  // https://docs.slack.dev/messaging/formatting-message-text#escaping

  // mangle off: marked scrambles autolinked email addresses into random HTML entities,
  // which Slack shows literally
  const lexer = new marked.Lexer({...marked.defaults, mangle: false});
  const tokenizer = (lexer as unknown as {tokenizer: marked.Tokenizer})
    .tokenizer;
  const inlineTextRule = (
    tokenizer as unknown as {rules: {inline: {text: RegExp}}}
  ).rules.inline.text;
  const escapeRule = (
    tokenizer as unknown as {rules: {inline: {escape: RegExp}}}
  ).rules.inline.escape;
  // Prose follows CommonMark: entity references (`&amp;`, `&#39;`) mean the character.
  const decodeEntities = (src: string): string =>
    decode(src, {isAttributeValue: false, strict: false});

  tokenizer.inlineText = (src: string) => {
    const cap = inlineTextRule.exec(src);
    if (!cap) return false as never;

    return {
      type: 'text',
      raw: cap[0],
      text: decodeEntities(cap[0]),
    };
  };

  // A backslash escape (`\<`, `\*`) is the character itself. marked HTML-escapes it into an
  // `escape` token that no emitter handled, so it was dropped.
  tokenizer.escape = (src: string) => {
    const cap = escapeRule.exec(src);
    if (!cap) return false as never;
    return {type: 'text', raw: cap[0], text: cap[1]} as never;
  };

  // marked HTML-escapes autolinks (`<https://…>`, bare URLs, addresses); undo that so the
  // emitters escape exactly once.
  for (const name of ['autolink', 'url'] as const) {
    const original = (
      tokenizer[name] as unknown as (
        src: string,
        mangle: (s: string) => string
      ) => marked.Tokens.Link | undefined
    ).bind(tokenizer);
    (tokenizer as unknown as Record<string, unknown>)[name] = (
      src: string,
      mangle: (s: string) => string
    ) => {
      const token = original(src, mangle);
      if (!token) return token;
      token.href = decodeEntities(token.href);
      token.text = decodeEntities(token.text);
      for (const child of token.tokens as marked.Tokens.Text[]) {
        child.text = decodeEntities(child.text);
        child.raw = child.text;
      }
      return token;
    };
  }

  const codespanRule =
    /^(?:\*{1,2})?(`+)([^`]|[^`][\s\S]*?[^`])\1(?!\*)(?:\*{1,2})?/;
  tokenizer.codespan = (src: string) => {
    const cap = codespanRule.exec(src);
    if (!cap) return false as never;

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

  return parseBlocks(tokens, options);
}
