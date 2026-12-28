import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../i18n';

/**
 * How to connect the studio's MCP server to each AI client, with the address of this studio filled in.
 * The same agents, in the same order, as docs/MCP.md, which has the sources and says which were verified (17.12.2026).
 * `npm run connect` (scripts/connect-agents.mjs) writes these entries into each agent's config file.
 */
export function McpGuide() {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const url = `${location.origin}/mcp`;
  const remote = !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(location.host);
  const auth = remote ? 'Bearer <token>' : '';
  const json = (v: unknown) => JSON.stringify(v, null, 2);
  const CLIENTS: { id: string; label: string; steps: [string, string][] }[] = [
    {
      id: 'all',
      label: L('הכול בפקודה אחת', 'All in one command'),
      steps: remote
        ? [
            [
              L(
                'הפקודה npm run connect מחברת את כל הסוכנים שמותקנים במחשב, אבל רק לסטודיו שרץ על אותו מחשב: היא לא כותבת טוקן לשום קובץ. לסטודיו שמגיעים אליו דרך האינטרנט בחרו את הסוכן שלכם למעלה והוסיפו את הטוקן לפי ההוראות שלו.',
                'npm run connect connects every agent installed on a computer, but only to a studio running on that same computer: it never writes a token to a file. For a studio reached over the internet, pick your agent above and add the token as its steps say.',
              ),
              '',
            ],
          ]
        : [
            [L('בתיקיית הסטודיו, בטרמינל. הפקודה מוצאת את הסוכנים שמותקנים במחשב (Claude Code, Claude Desktop, Codex, Copilot, Cursor, Gemini, OpenCode, Grok, Hermes, Pi) ומוסיפה לכל אחד את הסטודיו, בקובץ ההגדרות שלו. שרתים אחרים נשארים במקומם, ולכל קובץ נשמר גיבוי:', 'In the studio folder, in a terminal. It finds the agents installed on this computer (Claude Code, Claude Desktop, Codex, Copilot, Cursor, Gemini, OpenCode, Grok, Hermes, Pi) and adds the studio to each one, in its own config file. Other servers stay in place, and each file is backed up first:'), 'npm run connect'],
            [L('לראות מה ישתנה בלי לכתוב כלום:', 'See what would change, without writing anything:'), 'npm run connect -- --dry-run'],
            [L('רק סוכנים מסוימים, או להסיר:', 'Only some agents, or remove again:'), 'npm run connect -- --only claude-code,codex\nnpm run connect -- --remove'],
            [L('בדיקה שהסטודיו עונה ללקוח MCP אמיתי (מדפיסה כמה כלים יש):', 'Check that the studio answers a real MCP client (prints the number of tools):'), 'npm run test:mcp'],
          ],
    },
    {
      id: 'claude-code',
      label: 'Claude Code',
      steps: [
        [L('בטרמינל:', 'In a terminal:'), `claude mcp add --transport http --scope user yuv-studio ${url}${remote ? ` --header "Authorization: ${auth}"` : ''}`],
        [L('בדיקה (צריך להופיע Connected):', 'Check (it should say Connected):'), 'claude mcp get yuv-studio'],
      ],
    },
    {
      id: 'claude-desktop',
      label: 'Claude Desktop',
      steps: remote
        ? [
            [L('Settings > Connectors > Add custom connector, עם הכתובת הזו. ב-Authentication בחרו No sign-in, וב-Request headers הוסיפו authorization:', 'Settings > Connectors > Add custom connector with this address. Authentication: No sign-in; under Request headers add authorization:'), `${url}\n\nauthorization: ${auth}`],
            [L('אם אין אצלכם Request headers (בטא), הוסיפו ל-claude_desktop_config.json גשר mcp-remote:', 'If Request headers (beta) is missing for you, add an mcp-remote bridge to claude_desktop_config.json:'), JSON.stringify({ mcpServers: { 'yuv-studio': { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${AUTH_HEADER}'], env: { AUTH_HEADER: auth } } } }, null, 2)],
          ]
        : [
            [L('הכי פשוט, בתיקיית הסטודיו (ממלא את הנתיבים בעצמו):', 'Simplest, in the studio folder (it fills in the paths itself):'), 'npm run connect -- --only claude-desktop'],
            [L('או ביד: Settings > Developer > Edit Config, ואז הוסיפו לקובץ claude_desktop_config.json (שימו את התיקייה של הסטודיו, ואת הנתיב המלא של node אם האפליקציה לא מוצאת אותו):', 'Or by hand: Settings > Developer > Edit Config, then add to claude_desktop_config.json (use your studio folder, and the full path of node if the app does not find it):'), json({ mcpServers: { 'yuv-studio': { command: 'node', args: ['C:\\path\\to\\yuv-studio\\scripts\\mcp-bridge.mjs'], env: { STUDIO_URL: location.origin } } } })],
            [L('סגרו את Claude Desktop לגמרי ופתחו מחדש. השרת מופיע ב-Settings > Developer.', 'Quit Claude Desktop completely and reopen it. The server shows under Settings > Developer.'), ''],
          ],
    },
    {
      id: 'codex',
      label: 'Codex (OpenAI)',
      steps: [
        [L('בטרמינל:', 'In a terminal:'), remote ? `codex mcp add yuv-studio --url ${url} --bearer-token-env-var YUV_STUDIO_TOKEN` : `codex mcp add yuv-studio --url ${url}`],
        [L('או ב-~/.codex/config.toml:', 'Or in ~/.codex/config.toml:'), `[mcp_servers.yuv-studio]\nurl = "${url}"${remote ? '\nbearer_token_env_var = "YUV_STUDIO_TOKEN"' : ''}`],
        [L('בדיקה:', 'Check:'), 'codex mcp get yuv-studio'],
      ],
    },
    {
      id: 'copilot-cli',
      label: 'Copilot CLI',
      steps: [
        [L('בטרמינל:', 'In a terminal:'), `copilot mcp add --transport http yuv-studio ${url}${remote ? ` --header "Authorization: ${auth}"` : ''}`],
        [L('או ב-~/.copilot/mcp-config.json:', 'Or in ~/.copilot/mcp-config.json:'), json({ mcpServers: { 'yuv-studio': { type: 'http', url, ...(remote ? { headers: { Authorization: 'Bearer ${YUV_STUDIO_TOKEN}' } } : {}), tools: ['*'] } } })],
        [L('בדיקה:', 'Check:'), 'copilot mcp get yuv-studio'],
      ],
    },
    {
      id: 'cursor',
      label: 'Cursor',
      steps: [[L('ב-~/.cursor/mcp.json:', 'In ~/.cursor/mcp.json:'), JSON.stringify({ mcpServers: { 'yuv-studio': { url, ...(remote ? { headers: { Authorization: 'Bearer ${env:YUV_STUDIO_TOKEN}' } } : {}) } } }, null, 2)]],
    },
    {
      id: 'vscode',
      label: 'VS Code · Copilot',
      steps: [
        [L('ב-VS Code הריצו MCP: Open User Configuration (הקובץ mcp.json של הפרופיל) והוסיפו:', 'In VS Code run MCP: Open User Configuration (the profile\'s mcp.json) and add:'), json({ servers: { 'yuv-studio': { type: 'http', url, ...(remote ? { headers: { Authorization: auth } } : {}) } } })],
        ...(remote ? [] : ([[L('או בטרמינל:', 'Or in a terminal:'), `code --add-mcp ${JSON.stringify(JSON.stringify({ name: 'yuv-studio', type: 'http', url }))}`]] as [string, string][])),
        [L('בדיקה: הריצו MCP: List Servers.', 'Check: run MCP: List Servers.'), ''],
      ],
    },
    {
      id: 'gemini',
      label: 'Gemini CLI',
      steps: [
        [L('בטרמינל:', 'In a terminal:'), `gemini mcp add -s user -t http ${remote ? `-H "Authorization: ${auth}" ` : ''}yuv-studio ${url}`],
        [L('בדיקה:', 'Check:'), 'gemini mcp list'],
      ],
    },
    {
      id: 'opencode',
      label: 'OpenCode',
      steps: [
        ...(remote ? [] : ([[L('בטרמינל:', 'In a terminal:'), `opencode mcp add yuv-studio --url ${url}`]] as [string, string][])),
        [L('ב-~/.config/opencode/opencode.json:', 'In ~/.config/opencode/opencode.json:'), json({ mcp: { 'yuv-studio': { type: 'remote', url, ...(remote ? { headers: { Authorization: 'Bearer {env:YUV_STUDIO_TOKEN}' } } : {}), enabled: true } } })],
        [L('בדיקה (צריך להופיע connected):', 'Check (it should say connected):'), 'opencode mcp list'],
      ],
    },
    {
      id: 'grok',
      label: 'Grok CLI',
      steps: [
        [L('בטרמינל:', 'In a terminal:'), `grok mcp add --transport http yuv-studio ${url}${remote ? ` --header "Authorization: ${auth}"` : ''}`],
        [L('או ב-~/.grok/config.toml:', 'Or in ~/.grok/config.toml:'), `[mcp_servers.yuv-studio]\nurl = "${url}"${remote ? '\nheaders = { "Authorization" = "Bearer ${YUV_STUDIO_TOKEN}" }' : ''}`],
        [L('בדיקה (לחיצת יד ומספר הכלים):', 'Check (handshake and the number of tools):'), 'grok mcp doctor yuv-studio'],
      ],
    },
    ...(remote
      ? []
      : [
          {
            id: 'muse',
            label: 'Muse Code',
            steps: [
              [L('ב-~/.config/muse/settings.json (לפי התיעוד של Meta, עוד לא נבדק אצלנו):', "In ~/.config/muse/settings.json (from Meta's documentation, not tried here yet):"), json({ schema_version: 1, mcp_servers: { 'yuv-studio': { transport: 'streamable_http', url, enabled: true, mode: 'optional' } } })],
              [L('בדיקה: פותחים את muse וכותבים', 'Check: open muse and type'), '/mcp'],
            ] as [string, string][],
          },
        ]),
    {
      id: 'hermes',
      label: 'Hermes',
      steps: [
        [L('ב-config.yaml של Hermes (בתיקייה ~/.hermes, או איפה ש-HERMES_HOME מצביע):', 'In Hermes\' config.yaml (in ~/.hermes, or where HERMES_HOME points):'), `mcp_servers:\n  yuv-studio:\n    url: "${url}"${remote ? `\n    headers:\n      Authorization: "${auth}"` : ''}\n    enabled: true`],
        ...(remote ? [] : ([[L('או בטרמינל (שואל כמה שאלות בדרך):', 'Or in a terminal (it asks a few questions on the way):'), `hermes mcp add yuv-studio --url ${url}`]] as [string, string][])),
        [L('בדיקה (מתחבר ומציג את הכלים):', 'Check (connects and lists the tools):'), 'hermes mcp test yuv-studio'],
      ],
    },
    {
      id: 'pi',
      label: 'Pi',
      steps: [
        [L('בגרסאות של Pi שיש בהן MCP מובנה, בטרמינל:', 'In Pi versions with built-in MCP, in a terminal:'), `pi mcp add yuv-studio --url ${url}${remote ? ' --bearer-token-env-var YUV_STUDIO_TOKEN' : ''}`],
        [L('או ב-~/.pi/agent/mcp.json:', 'Or in ~/.pi/agent/mcp.json:'), json({ mcpServers: { 'yuv-studio': { url, ...(remote ? { headers: { Authorization: 'Bearer ${YUV_STUDIO_TOKEN}' } } : {}) } } })],
        [L('בדיקה: pi mcp list, או ‎/mcp בתוך שיחה. לפי התיעוד של Pi, לא נבדק אצלנו. ב-Pi ישן בלי MCP אפשר לעבוד מול ה-REST API של הסטודיו (docs/API.md).', 'Check: pi mcp list, or /mcp inside a session. From Pi\'s documentation, not run by us. On an older Pi without MCP, use the studio\'s REST API instead (docs/API.md).'), ''],
      ],
    },
    {
      id: 'chatgpt',
      label: 'ChatGPT',
      steps: [
        [
          L(
            'ChatGPT מתחבר מהענן, ולכן לא מגיע ל-127.0.0.1, ואין בו שדה לטוקן קבוע (רק OAuth או בלי אימות). כרגע אין לו דרך בטוחה להתחבר לסטודיו. השתמשו ב-Codex במקום.',
            'ChatGPT connects from the cloud, so it cannot reach 127.0.0.1, and it has no field for a fixed token (only OAuth or none). There is no safe way to connect it to the studio yet. Use Codex instead.',
          ),
          '',
        ],
      ],
    },
  ];
  const [tab, setTab] = useState(CLIENTS[0].id);
  const [copied, setCopied] = useState('');
  const c = CLIENTS.find((x) => x.id === tab)!;
  return (
    <div className="mcp-guide">
      <div className="chip-row wrap" role="tablist">
        {CLIENTS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={`chip-btn${tab === x.id ? ' active' : ''}`} onClick={() => setTab(x.id)}>
            {x.label}
          </button>
        ))}
      </div>
      {c.steps.map(([label, code], i) => (
        <div key={i} className="mcp-step">
          <p className="hint">{label}</p>
          {code && (
            <div className="code-wrap">
              <pre dir="ltr">{code}</pre>
              <button className="mini" onClick={() => (void navigator.clipboard.writeText(code), setCopied(`${tab}${i}`))} title={L('העתקה', 'Copy')} aria-label={L('העתקה', 'Copy')}>
                {copied === `${tab}${i}` ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          )}
        </div>
      ))}
      {remote && <p className="hint">{L('את <token> מחליפים בטוקן הגישה של הסטודיו (STUDIO_TOKEN בקובץ ‎.env). אל תשמרו אותו בקובץ שמשותף עם אחרים.', 'Replace <token> with the studio access token (STUDIO_TOKEN in .env). Keep it out of files you share.')}</p>}
    </div>
  );
}
