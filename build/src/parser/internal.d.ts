import { KnownBlock } from '@slack/types';
import { ParsingOptions } from '../types';
import { marked } from 'marked';
/**
 * Escape for a `mrkdwn` text object, where Slack treats `&`, `<` and `>` as control characters and
 * decodes exactly `&amp;`, `&lt;` and `&gt;` for display.
 * https://docs.slack.dev/messaging/formatting-message-text#escaping
 */
export declare function escapeMrkdwn(text: string): string;
/**
 * A URL inside a mrkdwn `<url|label>` link: `&` escaped like any mrkdwn text, and the characters
 * that would end or split the link (`<`, `>`, `|`) percent-encoded.
 */
export declare function escapeMrkdwnUrl(url: string): string;
export declare function parseBlocks(tokens: marked.TokensList, options?: ParsingOptions): KnownBlock[];
