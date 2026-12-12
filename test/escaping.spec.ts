import {markdownToBlocks} from '../src';
import {escapeMrkdwn, escapeMrkdwnUrl} from '../src/parser/internal';

// Slack decodes `&amp;`, `&lt;` and `&gt;` in mrkdwn text objects and shows rich_text elements,
// plain_text and raw_text as written. Escaping therefore happens where text is emitted, once,
// and only into mrkdwn. https://docs.slack.dev/messaging/formatting-message-text#escaping

const mrkdwn = (text: string) => [
  {type: 'section', text: {type: 'mrkdwn', text}},
];
const rich = (...elements: object[]) => [
  {type: 'rich_text', elements: [{type: 'rich_text_section', elements}]},
];
const code = (text: string) => ({type: 'text', text, style: {code: true}});
const text = (t: string) => ({type: 'text', text: t});

describe('escaping by target', () => {
  it('escapes prose once in mrkdwn', async () => {
    expect(await markdownToBlocks('a && b < c > d')).toStrictEqual(
      mrkdwn('a &amp;&amp; b &lt; c &gt; d')
    );
  });

  it('keeps a typed placeholder in bold and italics instead of dropping it', async () => {
    expect(await markdownToBlocks('**grant <id>** _x > y_')).toStrictEqual(
      mrkdwn('*grant &lt;id&gt;* _x &gt; y_')
    );
  });

  it('keeps a backslash-escaped character', async () => {
    expect(await markdownToBlocks('\\<id\\> \\*')).toStrictEqual(
      mrkdwn('&lt;id&gt; *')
    );
  });

  it('renders a paragraph with inline code as rich_text, code unescaped', async () => {
    expect(await markdownToBlocks('Run `cd ~/repo && make`')).toStrictEqual(
      rich(text('Run '), code('cd ~/repo && make'))
    );
  });

  it('keeps an entity typed inside code literal and decodes one in prose', async () => {
    expect(await markdownToBlocks('typed &amp; and `&amp;`')).toStrictEqual(
      rich(text('typed & and '), code('&amp;'))
    );
  });

  it('never escapes list item text or code', async () => {
    expect(
      await markdownToBlocks(
        '- run `tool grant <id>`\n- `tool access site --add <their address>` & more'
      )
    ).toStrictEqual([
      {
        type: 'rich_text',
        elements: [
          {
            type: 'rich_text_list',
            style: 'bullet',
            elements: [
              {
                type: 'rich_text_section',
                elements: [text('run '), code('tool grant <id>')],
              },
              {
                type: 'rich_text_section',
                elements: [
                  code('tool access site --add <their address>'),
                  text(' & more'),
                ],
              },
            ],
          },
        ],
      },
    ]);
  });

  it('renders a fenced block as rich_text_preformatted, unescaped', async () => {
    expect(await markdownToBlocks('```sh\na && b <c>\n```')).toStrictEqual([
      {
        type: 'rich_text',
        elements: [
          {
            type: 'rich_text_preformatted',
            elements: [text('a && b <c>')],
          },
        ],
      },
    ]);
  });

  it('renders a quote with code as rich_text_quote', async () => {
    expect(await markdownToBlocks('> a && b `<id>`')).toStrictEqual([
      {
        type: 'rich_text',
        elements: [
          {
            type: 'rich_text_quote',
            elements: [text('a && b '), code('<id>')],
          },
        ],
      },
    ]);
  });

  it('leaves heading plain_text and table raw_text unescaped', async () => {
    expect(await markdownToBlocks('# A & B <id>')).toStrictEqual([
      {type: 'header', text: {type: 'plain_text', text: 'A & B <id>'}},
    ]);
    const [tableBlock] = await markdownToBlocks(
      '| a&b | x > y |\n|---|---|\n| see <id> | 1 |'
    );
    expect(tableBlock).toMatchObject({
      rows: [
        [
          {type: 'raw_text', text: 'a&b'},
          {type: 'raw_text', text: 'x > y'},
        ],
        [
          {type: 'raw_text', text: 'see <id>'},
          {type: 'raw_text', text: '1'},
        ],
      ],
    });
  });

  it('writes a link in a raw_text cell as its label and URL', async () => {
    const [tableBlock] = await markdownToBlocks(
      '| h | i |\n|---|---|\n| [a & b](https://x.test/?a=1&b=2) | https://x.test/?c=1&d=2 |'
    );
    expect(tableBlock).toMatchObject({
      rows: [
        [{text: 'h'}, {text: 'i'}],
        [
          {type: 'raw_text', text: 'a & b (https://x.test/?a=1&b=2)'},
          {type: 'raw_text', text: 'https://x.test/?c=1&d=2'},
        ],
      ],
    });
  });

  it('escapes a link label and the & in its URL once', async () => {
    expect(
      await markdownToBlocks('[a & b](https://x.test/?a=1&b=2)')
    ).toStrictEqual(mrkdwn('<https://x.test/?a=1&amp;b=2|a &amp; b> '));
    expect(
      await markdownToBlocks('see https://x.test/?a=1&b=2 now')
    ).toStrictEqual(
      mrkdwn(
        'see <https://x.test/?a=1&amp;b=2|https://x.test/?a=1&amp;b=2>  now'
      )
    );
  });

  it('keeps a link in rich_text literal', async () => {
    expect(
      await markdownToBlocks('`x` [a & b](https://x.test/?a=1&b=2)')
    ).toStrictEqual(
      rich(code('x'), text(' '), {
        type: 'link',
        url: 'https://x.test/?a=1&b=2',
        text: 'a & b',
      })
    );
  });

  it('exports the escapers', () => {
    expect(escapeMrkdwn('&<>"')).toBe('&amp;&lt;&gt;"');
    expect(escapeMrkdwnUrl('https://x/?a=<1>&b=|')).toBe(
      'https://x/?a=%3C1%3E&amp;b=%7C'
    );
  });
});
