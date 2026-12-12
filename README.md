# Mack: Markdown to Slack Message Blocks

> Convert Markdown and GitHub Flavoured Markdown to Slack BlockKit Blocks

## About this fork

`@jarvus/mack` is a fork of [tryfabric/mack](https://github.com/tryfabric/mack) maintained by [Jarvus Innovations](https://github.com/JarvusInnovations). It was forked at upstream commit [`5dc0226`](https://github.com/tryfabric/mack/commit/5dc0226); upstream has been unmaintained since 2023 (last release `@tryfabric/mack@1.2.1`, June 2022).

```
npm install @jarvus/mack
```

What the fork adds over upstream 1.2.1:

- Markdown tables render as native Slack `table` blocks, with column alignment preserved ([`437cce3`](https://github.com/JarvusInnovations/mack/commit/437cce3))
- Markdown lists render as native Slack `rich_text` blocks ([`49c6620`](https://github.com/JarvusInnovations/mack/commit/49c6620))
- HTML entities are decoded correctly, including inside code blocks ([`dfd7b1a`](https://github.com/JarvusInnovations/mack/commit/dfd7b1a), [`9439113`](https://github.com/JarvusInnovations/mack/commit/9439113), [`c8205e7`](https://github.com/JarvusInnovations/mack/commit/c8205e7), [`d0a9d6c`](https://github.com/JarvusInnovations/mack/commit/d0a9d6c))
- `&`, `<` and `>` are escaped once, and only where Slack decodes them: `mrkdwn` text objects. `rich_text` elements, `plain_text` headers and `raw_text` table cells get the text exactly as written. Paragraphs and quotes holding inline code render as `rich_text`, and code blocks as `rich_text_preformatted`, so code is never escaped (see [Escaping](#escaping))
- Committed build output so the package can be installed straight from git ([`ccc4991`](https://github.com/JarvusInnovations/mack/commit/ccc4991))

See [CHANGELOG.md](CHANGELOG.md) for release history.

[![Node.js CI](https://github.com/JarvusInnovations/mack/actions/workflows/ci.yml/badge.svg)](https://github.com/JarvusInnovations/mack/actions/workflows/ci.yml)
[![Code Style: Google](https://img.shields.io/badge/code%20style-google-blueviolet.svg)](https://github.com/google/gts)

Mack is a Markdown parser to convert any Markdown content to Slack BlockKit block objects.

Text is truncated to fit within the Slack API's limits.

### Supported Markdown Elements

- All inline elements (italics, bold, strikethrough, inline code, hyperlinks)
- Lists (ordered, unordered, nested), as native `rich_text` blocks. Task-list items keep their state as a `☑ ` / `☐ ` prefix
- All headers
- Code blocks
- Block quotes (with some limitations)
- Images
- Thematic Breaks / Dividers
- Tables, as native Slack `table` blocks (column alignment preserved; Slack allows one table per message)

### Escaping

Slack treats `&`, `<` and `>` as control characters in `mrkdwn` text and decodes `&amp;`, `&lt;` and `&gt;` for display ([Slack docs](https://docs.slack.dev/messaging/formatting-message-text#escaping)). Other targets show text as written. Mack escapes at the point text is emitted:

| Markdown | Block | `a && b <id>` is emitted as |
| --- | --- | --- |
| paragraph, bold, italic, quote (no code) | `section` `mrkdwn` | `a &amp;&amp; b &lt;id&gt;` |
| link label / URL | `section` `mrkdwn` `<url\|label>` | label escaped; `&` in the URL as `&amp;`, `<` `>` `\|` percent-encoded |
| paragraph or quote holding inline code | `rich_text_section` / `rich_text_quote` | `a && b <id>` |
| list item (text, code, link) | `rich_text_list` | `a && b <id>` |
| code block | `rich_text_preformatted` | `a && b <id>` |
| heading | `header` `plain_text` | `a && b <id>` |
| table cell | `raw_text` | `a && b <id>` |

Entity references in prose (`&amp;`, `&#39;`) mean the character, as in CommonMark. Inside inline code and code blocks they are literal text.

### Not Yet Supported Markdown Elements

- Block quotes (limited functionality; does not support lists, headings, or images within the block quote)

## Installation

```
npm install @jarvus/mack
```

## Usage

```ts
import {markdownToBlocks} from '@jarvus/mack';

const blocks = await markdownToBlocks(`
# Hello world

* bulleted item 1
* bulleted item 2

abc _123_

![cat](https://images.unsplash.com/photo-1574158622682-e40e69881006)
`);
```

The `blocks` object now results in [this](https://app.slack.com/block-kit-builder/T01BFUV9UPJ#%7B%22blocks%22:%5B%7B%22text%22:%7B%22text%22:%22Hello%20world%22,%22type%22:%22plain_text%22%7D,%22type%22:%22header%22%7D,%7B%22text%22:%7B%22text%22:%22•%20bulleted%20item%201%5Cn•%20bulleted%20item%202%22,%22type%22:%22mrkdwn%22%7D,%22type%22:%22section%22%7D,%7B%22text%22:%7B%22text%22:%22abc%20_123_%22,%22type%22:%22mrkdwn%22%7D,%22type%22:%22section%22%7D,%7B%22alt_text%22:%22cat%22,%22image_url%22:%22https://images.unsplash.com/photo-1574158622682-e40e69881006?w=640%22,%22type%22:%22image%22%7D%5D%7D) payload.

## API

`async function markdownToBlocks(text: string, options?: ParsingOptions): Promise<KnownBlock[]>`

- `text`: the content to parse
- `options`: the options to use when parsing.

### Parsing Options

```ts
interface ParsingOptions {
  // Configure how lists are displayed
  lists?: ListOptions;
}

interface ListOptions {
  // Configure how task-list items show their state. Default: '☑ ' when checked, '☐ ' when not
  checkboxPrefix?: (checked: boolean) => string;
}
```

Task-list items render with their state as a text prefix (`☑ ` / `☐ `) inside the native list; `lists.checkboxPrefix` overrides the prefix.
