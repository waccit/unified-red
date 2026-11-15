// Run with: node --test test/multipage/*.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const mp = require('../../nodes/lib/ur_multipage');

function legacyEntry(names, params) {
    const vars = Object.keys(params);
    const n = names.length;
    return {
        names: { input: names.join(','), _arr: names },
        param: {
            input: vars.map((k) => ({ variable: k, values: params[k].join(',') })),
            _arr: names.map((_, i) => {
                const o = {};
                vars.forEach((k) => (o[k] = params[k][i]));
                return o;
            }),
        },
    };
}

// legacy runtime id: sorted vars from param.input, '.' + var + value
function legacyIds(instances) {
    const ids = [];
    instances.forEach((inst) => {
        const vars = [];
        inst.param.input.forEach((p) => vars.includes(p.variable) || vars.push(p.variable));
        vars.sort();
        inst.param._arr.forEach((p) => ids.push(vars.map((v) => '.' + v + p[v]).join('')));
    });
    return ids;
}

const SITE_PAGE_3 = [
    legacyEntry(['2.3.24', '2.3.25', '2.3.26', '2.3.27', '3.3.28'], {
        x: ['24', '25', '26', '27', '28'],
        ws: ['1', '1', '1', '1', '2'],
        index: ['200', '200', '200', '200', '201'],
        sid: ['2v29n17', '2v29n17', '2v29n17', '2v29n17', '2v29n17'],
    }),
];

describe('parseList', () => {
    it('parses single values, lists and ... ranges', () => {
        assert.deepEqual(mp.parseList('28').list, ['28']);
        assert.deepEqual(mp.parseList('4,8,7').list, ['4', '8', '7']);
        assert.deepEqual(mp.parseList('1.3.1...1.3.3').list, ['1.3.1', '1.3.2', '1.3.3']);
        assert.deepEqual(mp.parseList('1...3').list, ['1', '2', '3']);
    });
    it('mixes ranges and lists', () => {
        assert.deepEqual(mp.parseList('1.3.1...1.3.2,1.3.2A,1.3.3...1.3.4').list, [
            '1.3.1',
            '1.3.2',
            '1.3.2A',
            '1.3.3',
            '1.3.4',
        ]);
    });
    it('keeps zero padding', () => {
        assert.deepEqual(mp.parseList('VAV-08...VAV-10').list, ['VAV-08', 'VAV-09', 'VAV-10']);
    });
    it('accepts legacy numeric ranges but not hyphenated names', () => {
        assert.deepEqual(mp.parseList('1-3').list, ['1', '2', '3']);
        assert.deepEqual(mp.parseList('AHU-1').list, ['AHU-1']);
    });
    it('does not treat .. as a range', () => {
        assert.deepEqual(mp.parseList('a..b').list, ['a..b']);
    });
    it('reports errors', () => {
        assert.ok(mp.parseList('').err);
        assert.ok(mp.parseList('5...1').err);
        assert.ok(mp.parseList('A1...B3').err);
    });
});

describe('compressList', () => {
    it('round-trips with parseList', () => {
        const list = ['1.3.1', '1.3.2', '1.3.3', '1.3.6A', '7', '9'];
        const text = mp.compressList(list);
        assert.equal(text, '1.3.1...1.3.3,1.3.6A,7,9');
        assert.deepEqual(mp.parseList(text).list, list);
    });
    it('collapses a repeated value', () => {
        assert.equal(mp.compressList(['0', '0', '0']), '0');
    });
});

describe('topic patterns', () => {
    const pattern = 'glp/0/{sid}/*/Web Server/{ws}/oStatus{x}.*_{index}';
    it('lists variables', () => {
        assert.deepEqual(mp.patternVars(pattern), ['sid', 'ws', 'x', 'index']);
    });
    it('matches topics like the runtime', () => {
        const caps = mp.matchTopic(pattern, 'glp/0/2v29n17/fb/dev/lon/siot-1/if/Web Server/1/oStatus25.nvo_200');
        assert.deepEqual(caps, { sid: '2v29n17', ws: '1', x: '25', index: '200' });
        assert.equal(mp.matchTopic(pattern, 'glp/0/2v29n17/other'), null);
    });
    it('resolves a pattern for an instance', () => {
        assert.equal(
            mp.resolvePattern(pattern, { sid: 'a', ws: '0', x: '1' }),
            'glp/0/a/*/Web Server/0/oStatus1.*_{index}'
        );
    });
});

describe('fromLegacy', () => {
    it('suggests page, group and row scopes from the values', () => {
        const m = mp.fromLegacy('VAV-{x}', SITE_PAGE_3, 'tplCooling');
        const scopes = Object.fromEntries(m.vars.map((v) => [v.k, v.scope]));
        assert.deepEqual(scopes, { x: 'row', ws: 'group', index: 'group', sid: 'page' });
        assert.equal(m.expression, 'VAV-{name}');
        assert.equal(m.page.sid, '2v29n17');
        assert.equal(m.groups.length, 2);
        assert.equal(m.rows.length, 2);
        assert.equal(m.rows[0].name, '2.3.24...2.3.27');
        assert.equal(m.rows[0].vals.x, '24...27');
        assert.equal(m.rows[1].name, '3.3.28');
        assert.equal(m.rows[1].template, 'tplCooling');
    });

    it('keeps every instance id unchanged through the round trip', () => {
        const m = mp.fromLegacy('VAV-{x}', SITE_PAGE_3, 'tplCooling');
        const legacy = mp.toLegacy(m, { templated: true });
        assert.deepEqual(legacyIds(legacy.instances), legacyIds(SITE_PAGE_3));
        assert.equal(legacy.expression, 'VAV-{x}');
        assert.deepEqual(legacy.instances[0].templates, ['tplCooling', 'tplCooling', 'tplCooling', 'tplCooling']);
        assert.equal(mp.toLegacy(m).instances[0].templates, undefined);
        assert.equal(legacy.instances[0].strict, true);
        assert.deepEqual(legacy.instances[1].idx, [4]);
    });
});

describe('resolve', () => {
    const base = () => ({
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
            { name: '1.3.1...1.3.6', group: 'WS0', template: 'R', vals: { x: '1...6' } },
            { name: '1.3.7...1.3.9', group: 'WS0', template: 'C', vals: { x: '7...9' } },
        ],
    });

    it('expands rows into instances with per-row templates', () => {
        const res = mp.resolve(base(), { templated: true });
        assert.equal(res.issues.length, 0);
        assert.equal(res.instances.length, 9);
        assert.equal(res.instances[0].label, 'VAV-1.3.1');
        assert.equal(res.instances[0].id, '.index199.sid2v29n17.ws0.x1');
        assert.equal(res.instances[6].template, 'C');
    });

    it('flags count mismatches, missing groups and duplicates', () => {
        const m = base();
        m.rows[1].vals.x = '7...10';
        m.rows.push({ name: '3.3.28', group: '', template: 'C', vals: { x: '28' } });
        m.rows.push({ name: '1.3.99', group: 'WS0', template: 'R', vals: { x: '2' } });
        const msgs = mp.resolve(m, { templated: true }).issues.map((i) => i.msg).join('\n');
        assert.match(msgs, /x has 4 values, names has 3/);
        assert.match(msgs, /no group/);
        assert.match(msgs, /same values as VAV-1.3.2/);
    });

    it('requires a template on templated pages', () => {
        const m = base();
        m.rows[0].template = '';
        assert.match(mp.resolve(m, { templated: true }).issues[0].msg, /no template/);
        assert.equal(mp.resolve(m, { templated: true, defaultTemplate: 'R' }).issues.length, 0);
    });

    it('moves values when a scope changes', () => {
        const m = base();
        mp.setScope(m, 'ws', 'row');
        assert.equal(m.rows[0].vals.ws, '0');
        mp.setScope(m, 'ws', 'group');
        assert.equal(m.groups[0].vals.ws, '0');
        mp.setScope(m, 'sid', 'row');
        assert.equal(m.rows[1].vals.sid, '2v29n17');
    });

    it('adds variables found in patterns', () => {
        const m = base();
        const unused = mp.syncVars(m, ['sid', 'ws', 'x', 'index', 'extra']);
        assert.ok(m.vars.find((v) => v.k === 'extra' && v.scope === 'row'));
        assert.deepEqual(unused, []);
    });
});

describe('appendInstances', () => {
    it('merges another page into groups and rows', () => {
        const m = mp.fromLegacy('VAV-{x}', SITE_PAGE_3, 'C');
        const page1 = mp.flattenLegacy([
            legacyEntry(['1.3.1', '1.3.2'], {
                x: ['1', '2'],
                ws: ['0', '0'],
                index: ['199', '199'],
                sid: ['2v29n17', '2v29n17'],
            }),
        ]).map((f) => ({ name: f.name, params: f.params, template: 'R' }));
        const out = mp.appendInstances(m, page1);
        assert.equal(out.rows, 1);
        assert.equal(m.groups.length, 3);
        const last = m.rows[m.rows.length - 1];
        assert.deepEqual([last.name, last.vals.x, last.template, last.group], ['1.3.1...1.3.2'.replace('...', ','), '1,2', 'R', 'ws=0 index=199']);
        assert.equal(mp.resolve(m, { templated: true }).issues.length, 0);
    });
    it('skips instances whose whole-page values differ', () => {
        const m = mp.fromLegacy('VAV-{x}', SITE_PAGE_3, 'C');
        const out = mp.appendInstances(m, [{ name: '9.9.9', params: { x: '9', ws: '1', index: '200', sid: 'other' } }]);
        assert.equal(out.rows, 0);
        assert.match(out.warnings[0], /sid=other/);
    });
});

describe('analyzeDiscovery', () => {
    it('sorts instances and suggests rows and close matches', () => {
        const model = {
            v: 2,
            expression: 'VAV-{name}',
            vars: [
                { k: 'sid', scope: 'page' },
                { k: 'ws', scope: 'group' },
                { k: 'x', scope: 'row' },
                { k: 'index', scope: 'group' },
            ],
            page: { sid: 's1' },
            groups: [
                { id: 'WS0', vals: { ws: '0', index: '199' } },
                { id: 'WS1', vals: { ws: '1', index: '200' } },
                { id: 'WS2', vals: { ws: '2', index: '201' } },
            ],
            rows: [
                { name: '1.3.1...1.3.2', group: 'WS0', template: '', vals: { x: '1...2' } },
                { name: '3.3.28', group: 'WS2', template: '', vals: { x: '28' } },
            ],
        };
        const res = mp.resolve(model);
        const now = 1000000000;
        const data = {
            since: now - 3600e3,
            seen: { '.index199.sids1.ws0.x1': { n: 50, last: now - 5e3, topic: 't' } },
            unmatched: {
                a: { vals: { sid: 's1', ws: '1', x: '28', index: '200' }, n: 3, last: now },
                b: { vals: { sid: 's1', ws: '0', x: '10', index: '199' }, n: 3, last: now },
                c: { vals: { sid: 's1', ws: '0', x: '11', index: '199' }, n: 3, last: now },
                d: { vals: { sid: 'other', ws: '0', x: '12', index: '199' }, n: 3, last: now },
                // an existing instance seen by another template's widget: not a new instance
                e: { vals: { sid: 's1', ws: '0', x: '2', index: '199' }, n: 3, last: now },
            },
        };
        const out = mp.analyzeDiscovery(res, data, { now, silentAfterMs: 60e3 });
        assert.deepEqual(out.receiving.map((r) => r.label), ['VAV-1.3.1']);
        assert.deepEqual(out.silent.map((r) => r.label), ['VAV-1.3.2', 'VAV-3.3.28']);
        assert.equal(out.closeMatches.length, 1);
        assert.equal(out.closeMatches[0].instance.label, 'VAV-3.3.28');
        assert.equal(out.closeMatches[0].fixGroup, 'WS1');
        assert.equal(out.suggestions.length, 1);
        assert.equal(out.suggestions[0].group, 'WS0');
        assert.equal(out.suggestions[0].vals.x, '10,11');
    });
});
