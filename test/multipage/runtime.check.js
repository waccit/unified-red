// Integration check: starts Node-RED with the repo's nodes and a test flow, injects topics,
// then checks the menu (pseudo pages per template), routing and the discovery endpoint.
// usage: npm i --no-save node-red@4 socket.io-client@4, then: node test/multipage/runtime.check.js
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const repo = process.argv[2] || path.join(__dirname, '../..');
const mp = require(path.join(repo, 'nodes/lib/ur_multipage.js'));
const work = path.join(require('os').tmpdir(), 'ur-multipage-check');
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

const PATTERN = 'glp/0/{sid}/*/Web Server/{ws}/oStatus{x}.*_{index}';
const topic = (ws, x, idx) => `glp/0/2v29n17/fb/dev/lon/siot-1/if/Web Server/${ws}/oStatus${x}.nvo_${idx}`;

const model = {
    v: 2,
    expression: 'VAV-{name}',
    vars: [
        { k: 'sid', scope: 'page' },
        { k: 'ws', scope: 'group' },
        { k: 'x', scope: 'row' },
        { k: 'index', scope: 'group' },
    ],
    page: { sid: '2v29n17' },
    groups: [
        { id: 'WS0', vals: { ws: '0', index: '199' } },
        { id: 'WS1', vals: { ws: '1', index: '200' } },
    ],
    rows: [
        { name: '1.3.1...1.3.2', group: 'WS0', template: 'aaaaaaaaaaaaaaa1', vals: { x: '1...2' } },
        { name: '1.3.7', group: 'WS0', template: 'aaaaaaaaaaaaaaa2', vals: { x: '7' } },
        { name: '2.3.24', group: 'WS1', template: 'aaaaaaaaaaaaaaa1', vals: { x: '24' } },
    ],
};
const legacy = mp.toLegacy(model, { templated: true, defaultTemplate: 'aaaaaaaaaaaaaaa1' });

const legacyPageInstances = [
    {
        names: { input: '20', _arr: ['20'] },
        param: {
            input: [
                { variable: 'sid', values: '2v29n17' },
                { variable: 'ws', values: '3' },
                { variable: 'x', values: '20' },
                { variable: 'index', values: '202' },
            ],
            _arr: [{ sid: '2v29n17', ws: '3', x: '20', index: '202' }],
        },
    },
];

const flow = [
    { id: 'f0', type: 'tab', label: 'test' },
    { id: 'fold00000000home', type: 'ur_folder', name: 'Home', order: 1, icon: 'dashboard' },
    { id: 'fold0000000templ', type: 'ur_folder', name: 'Templates', order: 2, icon: 'dashboard' },
    // templates
    { id: 'aaaaaaaaaaaaaaa1', type: 'ur_page', name: 'VAV w Reheat', folder: 'fold0000000templ', pageType: 'multi', isMulti: true, isSingle: false, expression: 'T-{x}', instances: [], order: 1 },
    { id: 'aaaaaaaaaaaaaaa2', type: 'ur_page', name: 'VAV Cooling', folder: 'fold0000000templ', pageType: 'multi', isMulti: true, isSingle: false, expression: 'T-{x}', instances: [], order: 2 },
    { id: 'grpR', type: 'ur_group', name: 'Reheat', page: 'aaaaaaaaaaaaaaa1', order: 1, disp: true, widthLg: 6, widthMd: 6, widthSm: 12 },
    { id: 'grpC', type: 'ur_group', name: 'Cooling', page: 'aaaaaaaaaaaaaaa2', order: 1, disp: true, widthLg: 6, widthMd: 6, widthSm: 12 },
    { id: 'tabR', type: 'ur_tab', name: 'R', group: 'grpR', order: 1 },
    { id: 'tabC', type: 'ur_tab', name: 'C', group: 'grpC', order: 1 },
    { id: 'bbbbbbbbbbbbbbb1', type: 'ur_text', z: 'f0', tab: 'tabR', label: 'reheat status', format: '{{msg.payload}}', topicPattern: PATTERN, order: 1, wires: [] },
    { id: 'bbbbbbbbbbbbbbb2', type: 'ur_text', z: 'f0', tab: 'tabC', label: 'cooling status', format: '{{msg.payload}}', topicPattern: PATTERN, order: 1, wires: [] },
    // v2 inherited page with two templates
    {
        id: 'ccccccccccccccc1', type: 'ur_page', name: 'VAVs', folder: 'fold00000000home', pageType: 'inherited', refPage: 'aaaaaaaaaaaaaaa1',
        isMulti: true, isSingle: false, inheritInst: false, expression: legacy.expression, instances: legacy.instances, multi: model, order: 1,
    },
    // legacy inherited page
    {
        id: 'ccccccccccccccc2', type: 'ur_page', name: 'Old', folder: 'fold00000000home', pageType: 'inherited', refPage: 'aaaaaaaaaaaaaaa2',
        isMulti: true, isSingle: false, inheritInst: false, expression: 'OLD-{x}', instances: legacyPageInstances, order: 2,
    },
    // injects
    { id: 'i1', type: 'inject', z: 'f0', topic: topic(0, 1, 199), payload: 'r1', payloadType: 'str', wires: [['bbbbbbbbbbbbbbb1']] },
    { id: 'i2', type: 'inject', z: 'f0', topic: topic(0, 7, 199), payload: 'c7', payloadType: 'str', wires: [['bbbbbbbbbbbbbbb2']] },
    { id: 'i3', type: 'inject', z: 'f0', topic: topic(0, 10, 199), payload: 'c10', payloadType: 'str', wires: [['bbbbbbbbbbbbbbb2']] },
    { id: 'i4', type: 'inject', z: 'f0', topic: topic(3, 20, 202), payload: 'old', payloadType: 'str', wires: [['bbbbbbbbbbbbbbb2']] },
    { id: 'i5', type: 'inject', z: 'f0', topic: topic(0, 7, 199), payload: 'r7', payloadType: 'str', wires: [['bbbbbbbbbbbbbbb1']] },
];
fs.writeFileSync(path.join(work, 'flows.json'), JSON.stringify(flow, null, 1));
fs.writeFileSync(
    path.join(work, 'settings.js'),
    `module.exports = { uiPort: 1881, flowFile: 'flows.json', nodesDir: [${JSON.stringify(path.join(repo, 'nodes'))}], logging: { console: { level: 'warn' } }, ui: { path: 'ui' } };`
);

function req(method, p, body) {
    return new Promise((resolve, reject) => {
        const r = http.request({ host: '127.0.0.1', port: 1881, path: p, method, headers: { 'content-type': 'application/json' } }, (res) => {
            let d = '';
            res.on('data', (c) => (d += c));
            res.on('end', () => resolve({ status: res.statusCode, body: d }));
        });
        r.on('error', reject);
        if (body) r.write(JSON.stringify(body));
        r.end();
    });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    const nr = spawn(process.execPath, [require.resolve('node-red/red.js'), '-u', work, '-s', path.join(work, 'settings.js')], {
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    nr.stdout.on('data', (d) => (log += d));
    nr.stderr.on('data', (d) => (log += d));
    let ok = false;
    for (let i = 0; i < 60 && !ok; i++) {
        await sleep(1000);
        try {
            ok = (await req('GET', '/flows')).status === 200;
        } catch (e) {}
    }
    if (!ok) {
        console.log('Node-RED did not start\n' + log);
        process.exit(1);
    }
    await sleep(2000);
    const fails = [];
    const check = (cond, msg) => {
        console.log((cond ? 'PASS ' : 'FAIL ') + msg);
        if (!cond) fails.push(msg);
    };

    const lib = await req('GET', '/ur_page/lib/ur_multipage_editor.js');
    check(lib.status === 200 && lib.body.includes('URMultiPageEditor'), 'editor script served');
    check((await req('GET', '/ur_page/lib/..%2Fur_page.js')).status === 404, 'other files not served');

    // menu via socket.io
    const io = require('socket.io-client');
    const sock = io('http://127.0.0.1:1881', { path: '/ui/socket.io', transports: ['websocket'] });
    const menu = await new Promise((resolve) => {
        sock.on('ui-controls', (m) => resolve(m));
        setTimeout(() => resolve(null), 8000);
    });
    sock.close();
    check(!!menu, 'received ui-controls');
    if (menu) {
        const home = (menu.menu || []).find((f) => f.title === 'Home');
        const pages = home ? home.items : [];
        const titles = pages.map((p) => p.title);
        console.log('  Home pages:', titles.join(', '));
        check(
            JSON.stringify(titles.filter((t) => t.startsWith('VAV-'))) === JSON.stringify(['VAV-1.3.1', 'VAV-1.3.2', 'VAV-1.3.7', 'VAV-2.3.24']),
            'v2 page: one pseudo page per instance, in table order across templates'
        );
        const widgets = (p) => {
            const out = [];
            (p.items || []).forEach((g) => (g.items || []).forEach((t) => (t.items || []).forEach((w) => out.push(w.label))));
            return out;
        };
        const byTitle = Object.fromEntries(pages.map((p) => [p.title, widgets(p)]));
        check(JSON.stringify(byTitle['VAV-1.3.1']) === '["reheat status"]', 'VAV-1.3.1 uses the Reheat template');
        check(JSON.stringify(byTitle['VAV-1.3.7']) === '["cooling status"]', 'VAV-1.3.7 uses the Cooling template');
        check(JSON.stringify(byTitle['VAV-2.3.24']) === '["reheat status"]', 'VAV-2.3.24 uses the Reheat template');
        check(JSON.stringify(byTitle['OLD-20']) === '["cooling status"]', 'legacy inherited page still works');
        const p131 = pages.find((p) => p.title === 'VAV-1.3.1');
        check(p131 && p131.id === 'ccccccccccccccc1~0~.index199.sid2v29n17.ws0.x1', 'pseudo page id ' + (p131 && p131.id));
    }

    for (const id of ['i1', 'i2', 'i3', 'i4', 'i5']) {
        await req('POST', '/inject/' + id);
        await sleep(200);
    }
    await sleep(500);
    const disc = JSON.parse((await req('GET', '/ur_page/discovery?ids=aaaaaaaaaaaaaaa1,aaaaaaaaaaaaaaa2,ccccccccccccccc1')).body);
    console.log('  discovery seen:', Object.keys(disc.seen).join(' | '));
    console.log('  discovery unmatched:', Object.keys(disc.unmatched).join(' | '));
    check(!!disc.seen['.index199.sid2v29n17.ws0.x1'], 'reheat topic routed to VAV-1.3.1');
    check(!!disc.seen['.index199.sid2v29n17.ws0.x7'], 'cooling topic routed to VAV-1.3.7');
    check(!!disc.seen['.index202.sid2v29n17.ws3.x20'], 'legacy page topic routed');
    check(!!disc.unmatched['index=199&sid=2v29n17&ws=0&x=10'], 'unknown x=10 recorded as unmatched');
    // x=7 sent to the reheat widget: VAV-1.3.7 uses the cooling template, so no reheat instance has it
    check(disc.unmatched['index=199&sid=2v29n17&ws=0&x=7'] && disc.unmatched['index=199&sid=2v29n17&ws=0&x=7'].n === 1, 'per-template routing: x=7 on reheat widget is unmatched');

    const res = mp.resolve(model, { templated: true });
    const out = mp.analyzeDiscovery(res, disc, { now: disc.now, silentAfterMs: 60000 });
    check(out.receiving.map((r) => r.label).join() === 'VAV-1.3.1,VAV-1.3.7', 'analysis: receiving');
    check(out.silent.map((r) => r.label).join() === 'VAV-1.3.2,VAV-2.3.24', 'analysis: silent');
    check(out.suggestions.length === 1 && out.suggestions[0].group === 'WS0' && out.suggestions[0].count === 1, 'analysis: one suggestion (x=10) in WS0, existing x=7 ignored');

    nr.kill();
    if (/Error|TypeError/.test(log)) console.log('--- Node-RED log (errors) ---\n' + log.split('\n').filter((l) => /rror/.test(l)).slice(0, 20).join('\n'));
    console.log(fails.length ? fails.length + ' FAILED' : 'ALL PASSED');
    process.exit(fails.length ? 1 : 0);
})();
