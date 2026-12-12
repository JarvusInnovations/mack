import {
  DividerBlock,
  HeaderBlock,
  ImageBlock,
  KnownBlock,
  RichTextBlock,
  RichTextElement,
  RichTextList,
  RichTextSection,
  SectionBlock,
  TableBlock,
} from '@slack/types';
import {ListOptions, ParsingOptions} from '../types';
import {section, divider, header, image, table} from '../slack';
import {marked} from 'marked';
import {XMLParser} from 'fast-xml-parser';

type PhrasingToken =
  | marked.Tokens.Link
  | marked.Tokens.Em
  | marked.Tokens.Strong
  | marked.Tokens.Del
  | marked.Tokens.Br
  | marked.Tokens.Image
  | marked.Tokens.Codespan
  | marked.Tokens.Text
  | marked.Tokens.HTML;

function parsePlainText(element: PhrasingToken): string[] {
  switch (element.type) {
    case 'link':
    case 'em':
    case 'strong':
    case 'del':
      return element.tokens.flatMap(child =>
        parsePlainText(child as PhrasingToken)
      );

    case 'br':
      return [];

    case 'image':
      return [element.title ?? element.href];

    case 'text':
      return [element.text];

    case 'codespan':
    case 'html':
      return [element.raw];
  }
}

/** The text as written: for rich_text elements, plain_text and raw_text, which Slack shows as is. */
const literal = (text: string): string => text;

/**
 * Escape for a `mrkdwn` text object, where Slack treats `&`, `<` and `>` as control characters and
 * decodes exactly `&amp;`, `&lt;` and `&gt;` for display.
 * https://docs.slack.dev/messaging/formatting-message-text#escaping
 */
export function escapeMrkdwn(text: string): string {
  return text.replace(/[&<>]/g, char =>
    char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;'
  );
}

/**
 * A URL inside a mrkdwn `<url|label>` link: `&` escaped like any mrkdwn text, and the characters
 * that would end or split the link (`<`, `>`, `|`) percent-encoded.
 */
export function escapeMrkdwnUrl(url: string): string {
  return url
    .replace(/&/g, '&amp;')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/\|/g, '%7C');
}

type Escaper = (text: string) => string;

/** Does this phrasing content hold an inline code span (at any depth)? */
function hasCodespan(tokens: marked.Token[] | undefined): boolean {
  return (tokens ?? []).some(
    token =>
      token.type === 'codespan' ||
      hasCodespan((token as {tokens?: marked.Token[]}).tokens)
  );
}

function isSectionBlock(block: KnownBlock): block is SectionBlock {
  return block.type === 'section';
}

/**
 * Phrasing content as mrkdwn markup. `esc` is `escapeMrkdwn` for a mrkdwn text object and
 * `literal` for a raw_text table cell, which Slack shows as is.
 */
function parseMrkdwn(
  element: Exclude<PhrasingToken, marked.Tokens.Image>,
  esc: Escaper = escapeMrkdwn
): string {
  const children = (tokens: marked.Token[]) =>
    tokens.flatMap(child => parseMrkdwn(child as typeof element, esc)).join('');
  switch (element.type) {
    case 'link': {
      const label = children(element.tokens);
      if (esc === literal) {
        // raw_text shows `<url|label>` as typed: write the label, and the URL when it differs.
        return label === element.href ? label : `${label} (${element.href})`;
      }
      return `<${escapeMrkdwnUrl(element.href)}|${label}> `;
    }

    case 'em':
      return `_${children(element.tokens)}_`;

    case 'codespan':
      return `\`${esc(element.text)}\``;

    case 'strong':
      return `*${children(element.tokens)}*`;

    case 'text':
      return esc(element.text);

    case 'html':
      // Not HTML Slack can render: a literal the writer typed, such as `<id>`.
      return esc(element.raw);

    case 'del':
      return `~${children(element.tokens)}~`;

    default:
      return '';
  }
}

function addMrkdwn(
  content: string,
  accumulator: (SectionBlock | ImageBlock)[]
) {
  const last = accumulator[accumulator.length - 1];

  if (last && isSectionBlock(last) && last.text) {
    last.text.text += content;
  } else {
    accumulator.push(section(content));
  }
}

function parsePhrasingContentToStrings(
  element: PhrasingToken,
  accumulator: string[],
  esc: Escaper
) {
  if (element.type === 'image') {
    accumulator.push(element.href ?? element.title ?? element.text ?? 'image');
  } else {
    const text = parseMrkdwn(element, esc);
    accumulator.push(text);
  }
}

function parsePhrasingContent(
  element: PhrasingToken,
  accumulator: (SectionBlock | ImageBlock)[]
) {
  if (element.type === 'image') {
    const imageBlock: ImageBlock = image(
      element.href,
      element.text || element.title || element.href,
      element.title
    );
    accumulator.push(imageBlock);
  } else {
    const text = parseMrkdwn(element);
    addMrkdwn(text, accumulator);
  }
}

/**
 * A paragraph with inline code renders as a rich_text section, where code is a `code`-styled text
 * element shown exactly as written. In a mrkdwn text object Slack's handling of entities inside
 * backticks is undocumented, and an escaped `&` there was observed to show as `&amp;`.
 */
function parseRichParagraph(
  element: marked.Tokens.Paragraph,
  container: 'rich_text_section' | 'rich_text_quote' = 'rich_text_section'
): RichTextBlock {
  return {
    type: 'rich_text',
    elements: [
      {
        type: container,
        elements: element.tokens.flatMap(child =>
          parseRichTextElements(child as PhrasingToken)
        ),
      } as RichTextSection,
    ],
  };
}

function parseParagraph(element: marked.Tokens.Paragraph): KnownBlock[] {
  if (hasCodespan(element.tokens)) return [parseRichParagraph(element)];
  return element.tokens.reduce((accumulator, child) => {
    parsePhrasingContent(child as PhrasingToken, accumulator);
    return accumulator;
  }, [] as (SectionBlock | ImageBlock)[]);
}

function parseHeading(element: marked.Tokens.Heading): HeaderBlock {
  return header(
    element.tokens
      .flatMap(child => parsePlainText(child as PhrasingToken))
      .join('')
  );
}

/** A fenced or indented code block: a rich_text preformatted element, shown exactly as written. */
function parseCode(element: marked.Tokens.Code): RichTextBlock {
  return {
    type: 'rich_text',
    elements: [
      {
        type: 'rich_text_preformatted',
        elements: [{type: 'text', text: element.text || ' '}],
      },
    ],
  };
}

type RichTextStyle = {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
};

function parseRichTextElements(
  element: PhrasingToken,
  inheritedStyle: RichTextStyle = {}
): RichTextElement[] {
  switch (element.type) {
    case 'strong':
      return element.tokens.flatMap(child =>
        parseRichTextElements(child as PhrasingToken, {
          ...inheritedStyle,
          bold: true,
        })
      );

    case 'em':
      return element.tokens.flatMap(child =>
        parseRichTextElements(child as PhrasingToken, {
          ...inheritedStyle,
          italic: true,
        })
      );

    case 'del':
      return element.tokens.flatMap(child =>
        parseRichTextElements(child as PhrasingToken, {
          ...inheritedStyle,
          strike: true,
        })
      );

    case 'codespan': {
      const style = {...inheritedStyle, code: true};
      return [{type: 'text', text: element.text, style}];
    }

    case 'link': {
      const linkText = element.tokens
        .flatMap(child => parsePlainText(child as PhrasingToken))
        .join('');
      const hasStyle = Object.keys(inheritedStyle).length > 0;
      return [
        {
          type: 'link',
          url: element.href,
          text: linkText,
          ...(hasStyle && {style: inheritedStyle}),
        } as RichTextElement,
      ];
    }

    case 'text': {
      const hasStyle = Object.keys(inheritedStyle).length > 0;
      return [
        {
          type: 'text',
          text: element.text,
          ...(hasStyle && {style: inheritedStyle}),
        },
      ];
    }

    case 'br':
      return [{type: 'text', text: '\n'}];

    case 'image':
      return [{type: 'text', text: element.title ?? element.href}];

    case 'html':
      return [{type: 'text', text: element.raw}];

    default:
      return [];
  }
}

function parseListItemRichText(
  item: marked.Tokens.ListItem,
  options: ListOptions = {}
): RichTextSection {
  const paragraph = item.tokens[0] as marked.Tokens.Text;
  let elements: RichTextElement[] = [];

  if (paragraph && paragraph.type === 'text' && paragraph.tokens?.length) {
    elements = paragraph.tokens.flatMap(child =>
      parseRichTextElements(child as PhrasingToken)
    );
  } else if (paragraph) {
    elements = [{type: 'text', text: paragraph.text || ''}];
  }

  // A task item (`- [x]` / `- [ ]`) keeps its state: Slack's list block has no checkbox, so
  // the state becomes a text prefix, configurable through lists.checkboxPrefix as upstream.
  if (item.task) {
    const checked = item.checked === true;
    const prefix = options.checkboxPrefix?.(checked) ?? (checked ? '☑ ' : '☐ ');
    elements = [{type: 'text', text: prefix}, ...elements];
  }

  return {type: 'rich_text_section', elements};
}

function flattenListToRuns(
  element: marked.Tokens.List,
  depth = 0,
  options: ListOptions = {}
): {style: 'bullet' | 'ordered'; indent: number; section: RichTextSection}[] {
  const runs: {
    style: 'bullet' | 'ordered';
    indent: number;
    section: RichTextSection;
  }[] = [];
  const style = element.ordered ? 'ordered' : 'bullet';

  for (const item of element.items) {
    runs.push({
      style,
      indent: depth,
      section: parseListItemRichText(item, options),
    });

    // Process nested lists within this item
    for (let i = 1; i < item.tokens.length; i++) {
      const token = item.tokens[i];
      if (token.type === 'list') {
        runs.push(
          ...flattenListToRuns(token as marked.Tokens.List, depth + 1, options)
        );
      }
    }
  }

  return runs;
}

function parseList(
  element: marked.Tokens.List,
  options: ListOptions = {}
): RichTextBlock {
  const runs = flattenListToRuns(element, 0, options);

  // Group consecutive runs with the same style and indent into rich_text_list elements
  const listElements: RichTextList[] = [];
  for (const run of runs) {
    const last = listElements[listElements.length - 1];
    if (last && last.style === run.style && (last.indent ?? 0) === run.indent) {
      last.elements.push(run.section);
    } else {
      const listEl: RichTextList = {
        type: 'rich_text_list',
        style: run.style,
        elements: [run.section],
      };
      if (run.indent > 0) {
        listEl.indent = run.indent;
      }
      listElements.push(listEl);
    }
  }

  return {type: 'rich_text', elements: listElements};
}

function parseTableCell(cell: marked.Tokens.TableCell): {
  type: 'raw_text';
  text: string;
} {
  const texts = cell.tokens.reduce((accumulator, child) => {
    parsePhrasingContentToStrings(child as PhrasingToken, accumulator, literal);
    return accumulator;
  }, [] as string[]);
  return {type: 'raw_text', text: texts.join('')};
}

function parseTableRow(
  row: marked.Tokens.TableCell[]
): {type: 'raw_text'; text: string}[] {
  return row.map(cell => parseTableCell(cell));
}

function parseTable(element: marked.Tokens.Table): TableBlock {
  const alignMap: Record<string, 'left' | 'center' | 'right'> = {
    left: 'left',
    center: 'center',
    right: 'right',
  };
  const columnSettings = element.align.map(a => ({
    align: (a && alignMap[a]) || 'left',
  }));

  const rows = [element.header, ...element.rows].map(row => parseTableRow(row));

  return table(rows, columnSettings);
}

function parseBlockquote(element: marked.Tokens.Blockquote): KnownBlock[] {
  return element.tokens
    .filter(
      (child): child is marked.Tokens.Paragraph => child.type === 'paragraph'
    )
    .flatMap(p =>
      hasCodespan(p.tokens)
        ? [parseRichParagraph(p, 'rich_text_quote')]
        : parseParagraph(p).map(block => {
            if (isSectionBlock(block) && block.text?.text?.includes('\n'))
              block.text.text = '> ' + block.text.text.replace(/\n/g, '\n> ');
            return block;
          })
    );
}

function parseThematicBreak(): DividerBlock {
  return divider();
}

function parseHTML(
  element: marked.Tokens.HTML | marked.Tokens.Tag
): KnownBlock[] {
  const parser = new XMLParser({ignoreAttributes: false});
  const res = parser.parse(element.raw);

  if (res.img) {
    const tags = res.img instanceof Array ? res.img : [res.img];

    return tags
      .map((img: Record<string, string>) => {
        const url: string = img['@_src'];
        return image(url, img['@_alt'] || url);
      })
      .filter((e: Record<string, string>) => !!e);
  } else return [];
}

function parseToken(
  token: marked.Token,
  options: ParsingOptions
): KnownBlock[] {
  switch (token.type) {
    case 'heading':
      return [parseHeading(token)];

    case 'paragraph':
      return parseParagraph(token);

    case 'code':
      return [parseCode(token)];

    case 'blockquote':
      return parseBlockquote(token);

    case 'list':
      return [parseList(token, options.lists)];

    case 'table':
      return [parseTable(token)];

    case 'hr':
      return [parseThematicBreak()];

    case 'html':
      return parseHTML(token);

    default:
      return [];
  }
}

export function parseBlocks(
  tokens: marked.TokensList,
  options: ParsingOptions = {}
): KnownBlock[] {
  return tokens.flatMap(token => parseToken(token, options));
}
