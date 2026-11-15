// Editor check under jsdom: mounts the instance table on a legacy page and exercises it.
// usage: npm i --no-save jsdom jquery@3 jquery-ui-dist, then: node test/multipage/editor.check.js
const path = require('path');
const fs = require('fs');
const { JSDOM } = require('jsdom');

const repo = process.argv[2] || path.join(__dirname, '../..');
const dom = new JSDOM('<!doctype html><html><head></head><body><input id="expr"><div id="ed"></div></body></html>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
});
const w = dom.window;
const load = (file) => w.eval(fs.readFileSync(file, 'utf8'));
load(require.resolve('jquery/dist/jquery.js'));
load(require.resolve('jquery-ui-dist/jquery-ui.js'));
load(path.join(repo, 'nodes/lib/ur_multipage.js'));
load(path.join(repo, 'nodes/lib/ur_multipage_editor.js'));
const $ = w.jQuery;

const PATTERN = 'glp/0/{sid}/*/Web Server/{ws}/oStatus{x}.*_{index}';
const nodes = {
    fT: { id: 'fT', type: 'ur_folder', name: 'Templates' },
    tR: { id: 'tR', type: 'ur_page', name: 'VAV w/ Reheat', folder: 'fT', pageType: 'multi', isMulti: true },
    tC: { id: 'tC', type: 'ur_page', name: 'VAV Cooling Only', folder: 'fT', pageType: 'multi', isMulti: true },
    gR: { id: 'gR', type: 'ur_group', page: 'tR' },
    gC: { id: 'gC', type: 'ur_group', page: 'tC' },
    bR: { id: 'bR', type: 'ur_tab', group: 'gR' },
    bC: { id: 'bC', type: 'ur_tab', group: 'gC' },
    wR: { id: 'wR', type: 'ur_text', tab: 'bR', topicPattern: PATTERN },
    wC: { id: 'wC', type: 'ur_text', tab: 'bC', topicPattern: PATTERN },
};
const notes = [];
w.RED = {
    nodes: {
        node: (id) => nodes[id] || null,
        eachConfig: (fn) => Object.values(nodes).filter((n) => /^ur_(page|folder|group|tab)$/.test(n.type)).forEach(fn),
        eachNode: (fn) => Object.values(nodes).filter((n) => !/^ur_(page|folder|group|tab)$/.test(n.type)).forEach(fn),
    },
    notify: (m, t) => notes.push(t + ': ' + m),
};

// the customer's "VAV-2.3.24 thru 3.3.28" page, legacy format
const names = ['2.3.24', '2.3.25', '2.3.26', '2.3.27', '3.3.28'];
const ws = ['1', '1', '1', '1', '2'];
const idx = ['200', '200', '200', '200', '201'];
const page = {
    id: 'p1',
    name: 'VAV-2.3.24 thru 3.3.28',
    pageType: 'inherited',
    refPage: 'tC',
    isMulti: true,
    expression: 'VAV-{x}',
    instances: [
        {
            names: { input: names.join(','), _arr: names },
            param: {
                input: [
                    { variable: 'x', values: '24,25,26,27,28' },
                    { variable: 'ws', values: ws.join(',') },
                    { variable: 'index', values: idx.join(',') },
                    { variable: 'sid', values: '2v29n17,2v29n17,2v29n17,2v29n17,2v29n17' },
                ],
                _arr: names.map((n, i) => ({ x: String(24 + i), ws: ws[i], index: idx[i], sid: '2v29n17' })),
            },
        },
    ],
};
nodes.p1 = page;

const fails = [];
const check = (cond, msg) => {
    console.log((cond ? 'PASS ' : 'FAIL ') + msg);
    if (!cond) fails.push(msg);
};

const ed = w.URMultiPageEditor.mount($('#ed'), {
    node: page,
    getPageType: () => 'inherited',
    getDefaultTemplate: () => 'tC',
    expressionInput: $('#expr'),
});
const flush = () => new Promise((r) => setTimeout(r, 250));

(async () => {
    await flush();
    const $ed = $('#ed');
    check($('#expr').val() === 'VAV-{name}', 'expression converted to {name}');
    check($ed.find('[data-scope]').length === 4, '4 variables with scope selectors');
    check($ed.find('[data-page="sid"]').val() === '2v29n17', 'sid suggested as a page value');
    check($ed.find('[data-gid]').length === 2, '2 groups suggested (ws/index)');
    check($ed.find('[data-name]').length === 2, 'legacy page converted to 2 rows');
    check($ed.find('[data-name="0"]').val() === '2.3.24...2.3.27', 'range row names');
    check($ed.find('[data-summary]').text().includes('5 instances'), 'summary: 5 instances, no problems');
    check($ed.find('[data-rtpl]').length === 2, 'template column shown for inherited page');

    // break a row: wrong count
    $ed.find('[data-rval="0"][data-k="x"]').val('24...26').trigger('input');
    await flush();
    check($ed.find('[data-status="0"]').text().includes('x has 3 values, names has 4'), 'row status shows count mismatch');
    check($ed.find('[data-summary]').text().includes('problem'), 'summary lists the problem');
    $ed.find('[data-rval="0"][data-k="x"]').val('24...27').trigger('input');
    await flush();

    // open a row, pick an instance, see the resolved topic
    $ed.find('[data-toggle="0"]').trigger('click');
    await flush();
    check($ed.find('[data-insts="0"] [data-pick]').length === 4, 'expanded row lists 4 instances');
    $ed.find('[data-insts="0"] [data-pick="1"]').trigger('click');
    await flush();
    const resolved = $ed.find('[data-resolved]').text();
    check(resolved.includes('VAV-2.3.25') && resolved.includes('glp/0/2v29n17/*/Web Server/1/oStatus25.*_200'), 'resolved panel shows topic');

    // topic tester
    $ed.find('[data-test]').val('glp/0/2v29n17/fb/dev/lon/siot-1/if/Web Server/2/oStatus28.nvo_201').trigger('input');
    await flush();
    check($ed.find('[data-testresult]').text().includes('Routes to VAV-3.3.28'), 'tester routes to VAV-3.3.28');
    $ed.find('[data-test]').val('glp/0/2v29n17/fb/dev/lon/siot-1/if/Web Server/2/oStatus99.nvo_201').trigger('input');
    await flush();
    check($ed.find('[data-testresult]').text().includes('no instance has these values'), 'tester: matched pattern, no instance');

    // scope change: ws to per row
    $ed.find('[data-scope]').eq(1).val('row').trigger('change'); // vars: x, ws, index, sid
    await flush();
    check($ed.find('[data-rval][data-k="ws"]').length === 2, 'ws became a row column');
    check($ed.find('[data-rval="1"][data-k="ws"]').val() === '2', 'ws value carried over from the group');
    $ed.find('[data-scope]').eq(1).val('group').trigger('change');
    await flush();

    // template per row + add a row
    $ed.find('[data-addrow]').trigger('click');
    await flush();
    $ed.find('[data-name="2"]').val('1.3.1...1.3.6').trigger('input');
    $ed.find('[data-rval="2"][data-k="x"]').val('1...6').trigger('input');
    $ed.find('[data-rgroup="2"]').val($ed.find('[data-rgroup="2"] option').eq(1).val()).trigger('change');
    $ed.find('[data-rtpl="2"]').val('tR').trigger('change');
    await flush();
    check($ed.find('[data-status="2"]').text().includes('6 instances'), 'new row: 6 instances');

    // paste dialog
    $ed.find('[data-paste]').trigger('click');
    await flush();
    const $dlg = $('.ui-dialog').last();
    $dlg.find('textarea').val('Names\tx\tGroup\tTemplate\n1.3.7...1.3.9\t7...9\tws=1 index=200\tVAV Cooling Only');
    $dlg.find('button:contains("Add rows")').trigger('click');
    await flush();
    check($ed.find('[data-name]').length === 4, 'paste added a row');
    check($ed.find('[data-rtpl="3"]').val() === 'tC', 'paste matched template by name');

    // discover dialog with stubbed data
    const now = Date.now();
    $.getJSON = () => $.Deferred().resolve({
        now, since: now - 3600e3,
        seen: { '.index200.sid2v29n17.ws1.x24': { n: 120, last: now - 4000, topic: 't' } },
        unmatched: {
            a: { vals: { sid: '2v29n17', ws: '2', x: '29', index: '201' }, n: 40, first: now - 3000e3, last: now - 2000 },
            b: { vals: { sid: '2v29n17', ws: '2', x: '30', index: '201' }, n: 41, first: now - 3000e3, last: now - 2000 },
        },
    }).promise();
    $ed.find('[data-discover]').trigger('click');
    await flush();
    const $dd = $('.ui-dialog').last();
    check($dd.find('[data-tab="new"]').text().includes('Not configured (2)'), 'discover: 2 not configured');
    check($dd.find('[data-tab="recv"]').text().includes('Receiving (1)'), 'discover: 1 receiving');
    check($dd.find('[data-tab="silent"]').text().includes('Silent (13)'), 'discover: 13 silent (14 instances minus 1 receiving)');
    check($dd.find('[data-sg-names]').length === 1, 'discover: one suggested row');
    $dd.find('[data-sg-names="0"]').val('3.3.29...3.3.30').trigger('input');
    check($dd.find('[data-sg-status="0"]').text().includes('Ready'), 'discover: names count ok');
    $dd.find('[data-tab="silent"]').trigger('click');
    await flush();
    check($('.ui-dialog').last().find('[data-mute]').length === 13, 'discover: silent tab lists instances');
    $('.ui-dialog').last().find('[data-tab="new"]').trigger('click');
    await flush();
    $('.ui-dialog').last().find('button:contains("Add selected rows")').trigger('click');
    await flush();
    check($ed.find('[data-name]').length === 5 && $ed.find('[data-name="4"]').val() === '3.3.29...3.3.30', 'discover: suggested row added');
    check($ed.find('[data-rgroup="4"]').val() === 'ws=2 index=201', 'discover: row placed in the matching group');

    // save
    const model = ed.getModel();
    const legacy = w.URMultiPage.toLegacy(model, ed.getContext());
    const flat = w.URMultiPage.flattenLegacy(legacy.instances);
    check(flat.length === 16, 'saved 16 instances (5 + 6 + 3 + 2)');
    check(legacy.expression === 'VAV-{x}', 'legacy expression for older runtimes');
    check(legacy.instances.some((e) => e.templates && e.templates[0] === 'tR'), 'saved per-row templates');
    const ids = w.URMultiPage.resolve(model, ed.getContext()).instances.slice(0, 5).map((i) => i.id);
    check(ids[0] === '.index200.sid2v29n17.ws1.x24' && ids[4] === '.index201.sid2v29n17.ws2.x28', 'existing instance ids unchanged');

    if (notes.length) console.log('notifications:', notes);
    console.log(fails.length ? fails.length + ' FAILED' : 'ALL PASSED');
    process.exit(fails.length ? 1 : 0);
})().catch((e) => {
    console.log('ERROR', e);
    process.exit(1);
});
