"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseBlocks = exports.escapeMrkdwnUrl = exports.escapeMrkdwn = void 0;
const slack_1 = require("../slack");
const fast_xml_parser_1 = require("fast-xml-parser");
function parsePlainText(element) {
    var _a;
    switch (element.type) {
        case 'link':
        case 'em':
        case 'strong':
        case 'del':
            return element.tokens.flatMap(child => parsePlainText(child));
        case 'br':
            return [];
        case 'image':
            return [(_a = element.title) !== null && _a !== void 0 ? _a : element.href];
        case 'text':
            return [element.text];
        case 'codespan':
        case 'html':
            return [element.raw];
    }
}
/** The text as written: for rich_text elements, plain_text and raw_text, which Slack shows as is. */
const literal = (text) => text;
/**
 * Escape for a `mrkdwn` text object, where Slack treats `&`, `<` and `>` as control characters and
 * decodes exactly `&amp;`, `&lt;` and `&gt;` for display.
 * https://docs.slack.dev/messaging/formatting-message-text#escaping
 */
function escapeMrkdwn(text) {
    return text.replace(/[&<>]/g, char => char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;');
}
exports.escapeMrkdwn = escapeMrkdwn;
/**
 * A URL inside a mrkdwn `<url|label>` link: `&` escaped like any mrkdwn text, and the characters
 * that would end or split the link (`<`, `>`, `|`) percent-encoded.
 */
function escapeMrkdwnUrl(url) {
    return url
        .replace(/&/g, '&amp;')
        .replace(/</g, '%3C')
        .replace(/>/g, '%3E')
        .replace(/\|/g, '%7C');
}
exports.escapeMrkdwnUrl = escapeMrkdwnUrl;
/** Does this phrasing content hold an inline code span (at any depth)? */
function hasCodespan(tokens) {
    return (tokens !== null && tokens !== void 0 ? tokens : []).some(token => token.type === 'codespan' ||
        hasCodespan(token.tokens));
}
function isSectionBlock(block) {
    return block.type === 'section';
}
/**
 * Phrasing content as mrkdwn markup. `esc` is `escapeMrkdwn` for a mrkdwn text object and
 * `literal` for a raw_text table cell, which Slack shows as is.
 */
function parseMrkdwn(element, esc = escapeMrkdwn) {
    const children = (tokens) => tokens.flatMap(child => parseMrkdwn(child, esc)).join('');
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
function addMrkdwn(content, accumulator) {
    const last = accumulator[accumulator.length - 1];
    if (last && isSectionBlock(last) && last.text) {
        last.text.text += content;
    }
    else {
        accumulator.push(slack_1.section(content));
    }
}
function parsePhrasingContentToStrings(element, accumulator, esc) {
    var _a, _b, _c;
    if (element.type === 'image') {
        accumulator.push((_c = (_b = (_a = element.href) !== null && _a !== void 0 ? _a : element.title) !== null && _b !== void 0 ? _b : element.text) !== null && _c !== void 0 ? _c : 'image');
    }
    else {
        const text = parseMrkdwn(element, esc);
        accumulator.push(text);
    }
}
function parsePhrasingContent(element, accumulator) {
    if (element.type === 'image') {
        const imageBlock = slack_1.image(element.href, element.text || element.title || element.href, element.title);
        accumulator.push(imageBlock);
    }
    else {
        const text = parseMrkdwn(element);
        addMrkdwn(text, accumulator);
    }
}
/**
 * A paragraph with inline code renders as a rich_text section, where code is a `code`-styled text
 * element shown exactly as written. In a mrkdwn text object Slack's handling of entities inside
 * backticks is undocumented, and an escaped `&` there was observed to show as `&amp;`.
 */
function parseRichParagraph(element, container = 'rich_text_section') {
    return {
        type: 'rich_text',
        elements: [
            {
                type: container,
                elements: element.tokens.flatMap(child => parseRichTextElements(child)),
            },
        ],
    };
}
function parseParagraph(element) {
    if (hasCodespan(element.tokens))
        return [parseRichParagraph(element)];
    return element.tokens.reduce((accumulator, child) => {
        parsePhrasingContent(child, accumulator);
        return accumulator;
    }, []);
}
function parseHeading(element) {
    return slack_1.header(element.tokens
        .flatMap(child => parsePlainText(child))
        .join(''));
}
/** A fenced or indented code block: a rich_text preformatted element, shown exactly as written. */
function parseCode(element) {
    return {
        type: 'rich_text',
        elements: [
            {
                type: 'rich_text_preformatted',
                elements: [{ type: 'text', text: element.text || ' ' }],
            },
        ],
    };
}
function parseRichTextElements(element, inheritedStyle = {}) {
    var _a;
    switch (element.type) {
        case 'strong':
            return element.tokens.flatMap(child => parseRichTextElements(child, {
                ...inheritedStyle,
                bold: true,
            }));
        case 'em':
            return element.tokens.flatMap(child => parseRichTextElements(child, {
                ...inheritedStyle,
                italic: true,
            }));
        case 'del':
            return element.tokens.flatMap(child => parseRichTextElements(child, {
                ...inheritedStyle,
                strike: true,
            }));
        case 'codespan': {
            const style = { ...inheritedStyle, code: true };
            return [{ type: 'text', text: element.text, style }];
        }
        case 'link': {
            const linkText = element.tokens
                .flatMap(child => parsePlainText(child))
                .join('');
            const hasStyle = Object.keys(inheritedStyle).length > 0;
            return [
                {
                    type: 'link',
                    url: element.href,
                    text: linkText,
                    ...(hasStyle && { style: inheritedStyle }),
                },
            ];
        }
        case 'text': {
            const hasStyle = Object.keys(inheritedStyle).length > 0;
            return [
                {
                    type: 'text',
                    text: element.text,
                    ...(hasStyle && { style: inheritedStyle }),
                },
            ];
        }
        case 'br':
            return [{ type: 'text', text: '\n' }];
        case 'image':
            return [{ type: 'text', text: (_a = element.title) !== null && _a !== void 0 ? _a : element.href }];
        case 'html':
            return [{ type: 'text', text: element.raw }];
        default:
            return [];
    }
}
function parseListItemRichText(item, options = {}) {
    var _a, _b, _c;
    const paragraph = item.tokens[0];
    let elements = [];
    if (paragraph && paragraph.type === 'text' && ((_a = paragraph.tokens) === null || _a === void 0 ? void 0 : _a.length)) {
        elements = paragraph.tokens.flatMap(child => parseRichTextElements(child));
    }
    else if (paragraph) {
        elements = [{ type: 'text', text: paragraph.text || '' }];
    }
    // A task item (`- [x]` / `- [ ]`) keeps its state: Slack's list block has no checkbox, so
    // the state becomes a text prefix, configurable through lists.checkboxPrefix as upstream.
    if (item.task) {
        const checked = item.checked === true;
        const prefix = (_c = (_b = options.checkboxPrefix) === null || _b === void 0 ? void 0 : _b.call(options, checked)) !== null && _c !== void 0 ? _c : (checked ? '☑ ' : '☐ ');
        elements = [{ type: 'text', text: prefix }, ...elements];
    }
    return { type: 'rich_text_section', elements };
}
function flattenListToRuns(element, depth = 0, options = {}) {
    const runs = [];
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
                runs.push(...flattenListToRuns(token, depth + 1, options));
            }
        }
    }
    return runs;
}
function parseList(element, options = {}) {
    var _a;
    const runs = flattenListToRuns(element, 0, options);
    // Group consecutive runs with the same style and indent into rich_text_list elements
    const listElements = [];
    for (const run of runs) {
        const last = listElements[listElements.length - 1];
        if (last && last.style === run.style && ((_a = last.indent) !== null && _a !== void 0 ? _a : 0) === run.indent) {
            last.elements.push(run.section);
        }
        else {
            const listEl = {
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
    return { type: 'rich_text', elements: listElements };
}
function parseTableCell(cell) {
    const texts = cell.tokens.reduce((accumulator, child) => {
        parsePhrasingContentToStrings(child, accumulator, literal);
        return accumulator;
    }, []);
    return { type: 'raw_text', text: texts.join('') };
}
function parseTableRow(row) {
    return row.map(cell => parseTableCell(cell));
}
function parseTable(element) {
    const alignMap = {
        left: 'left',
        center: 'center',
        right: 'right',
    };
    const columnSettings = element.align.map(a => ({
        align: (a && alignMap[a]) || 'left',
    }));
    const rows = [element.header, ...element.rows].map(row => parseTableRow(row));
    return slack_1.table(rows, columnSettings);
}
function parseBlockquote(element) {
    return element.tokens
        .filter((child) => child.type === 'paragraph')
        .flatMap(p => hasCodespan(p.tokens)
        ? [parseRichParagraph(p, 'rich_text_quote')]
        : parseParagraph(p).map(block => {
            var _a, _b;
            if (isSectionBlock(block) && ((_b = (_a = block.text) === null || _a === void 0 ? void 0 : _a.text) === null || _b === void 0 ? void 0 : _b.includes('\n')))
                block.text.text = '> ' + block.text.text.replace(/\n/g, '\n> ');
            return block;
        }));
}
function parseThematicBreak() {
    return slack_1.divider();
}
function parseHTML(element) {
    const parser = new fast_xml_parser_1.XMLParser({ ignoreAttributes: false });
    const res = parser.parse(element.raw);
    if (res.img) {
        const tags = res.img instanceof Array ? res.img : [res.img];
        return tags
            .map((img) => {
            const url = img['@_src'];
            return slack_1.image(url, img['@_alt'] || url);
        })
            .filter((e) => !!e);
    }
    else
        return [];
}
function parseToken(token, options) {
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
function parseBlocks(tokens, options = {}) {
    return tokens.flatMap(token => parseToken(token, options));
}
exports.parseBlocks = parseBlocks;
//# sourceMappingURL=internal.js.map