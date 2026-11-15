/**
 * Unified-RED Multi Page model (v2)
 *
 * Shared by the Node-RED runtime (require) and the editor (window.URMultiPage).
 *
 * A v2 model describes the instances of a Multi Page as a table:
 *
 *   {
 *     v: 2,
 *     expression: 'VAV-{name}',                 // {name} (or legacy {x}) is replaced by each instance name
 *     vars:   [{ k: 'sid', scope: 'page' },     // variable names come from widget topic patterns;
 *              { k: 'ws', scope: 'group' },     // the integrator decides where each value is set
 *              { k: 'x', scope: 'row' }],
 *     page:   { sid: '2v29n17' },               // values for page-scoped variables
 *     groups: [{ id: 'WS0', vals: { ws: '0' } }],// values for group-scoped variables
 *     rows:   [{ name: '1.3.1...1.3.6',         // one row may stand for many instances
 *                group: 'WS0',
 *                template: '',                  // inherited pages: referenced page id ('' = page default)
 *                vals: { x: '1...6' } }]
 *   }
 *
 * Cell syntax: a single value, a list (a,b,c), a range (1.3.1...1.3.6 counts the trailing number up),
 * or any mix (1.3.1...1.3.6,1.3.6A,1.3.7...1.3.20). Legacy numeric ranges (1-5) are still accepted.
 * A single value in a row applies to every instance in that row.
 *
 * The model is saved alongside the legacy `instances` array (see toLegacy), which the runtime keeps
 * consuming, so instance IDs and saved widget state are unchanged.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.URMultiPage = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var SCOPES = ['page', 'group', 'row'];

    function str(v) {
        return v === undefined || v === null ? '' : String(v);
    }

    function isBlank(v) {
        return str(v).trim() === '';
    }

    function clone(o) {
        return JSON.parse(JSON.stringify(o));
    }

    // ---------------------------------------------------------------- cell parsing

    function expandRange(a, b, item) {
        var ma = /^(.*?)(\d+)$/.exec(a.trim());
        var mb = /^(.*?)(\d+)$/.exec(b.trim());
        if (!ma || !mb) return { err: 'range "' + item + '" must end in numbers on both sides' };
        if (ma[1] !== mb[1]) return { err: 'range "' + item + '" has different prefixes' };
        var start = parseInt(ma[2], 10);
        var end = parseInt(mb[2], 10);
        if (end < start) return { err: 'range "' + item + '" counts down' };
        if (end - start > 10000) return { err: 'range "' + item + '" is too large' };
        var pad = ma[2].length > 1 && ma[2].charAt(0) === '0' ? ma[2].length : 0;
        var out = [];
        for (var n = start; n <= end; n++) {
            var s = String(n);
            while (s.length < pad) s = '0' + s;
            out.push(ma[1] + s);
        }
        return { list: out };
    }

    /**
     * Parses a cell into a list of values.
     * @returns {{list: string[]}|{err: string}}
     */
    function parseList(spec) {
        if (isBlank(spec)) return { err: 'not set' };
        var parts = str(spec)
            .split(',')
            .map(function (p) {
                return p.trim();
            })
            .filter(function (p) {
                return p !== '';
            });
        var out = [];
        for (var i = 0; i < parts.length; i++) {
            var p = parts[i];
            var r;
            if (p.indexOf('...') >= 0) {
                var ab = p.split('...');
                if (ab.length !== 2) return { err: 'bad range "' + p + '"' };
                r = expandRange(ab[0], ab[1], p);
            } else if (/^\d+\s*-\s*\d+$/.test(p)) {
                var lr = p.split('-');
                r = expandRange(lr[0], lr[1], p);
            } else {
                r = { list: [p] };
            }
            if (r.err) return r;
            out = out.concat(r.list);
        }
        if (!out.length) return { err: 'not set' };
        return { list: out };
    }

    /**
     * Compresses a list of values into the shortest cell text (runs of 3+ become ranges).
     */
    function compressList(list) {
        var parts = [];
        var i = 0;
        while (i < list.length) {
            var m = /^(.*?)(\d+)$/.exec(str(list[i]));
            var j = i;
            if (m) {
                while (j + 1 < list.length) {
                    var n = /^(.*?)(\d+)$/.exec(str(list[j + 1]));
                    var prev = /^(.*?)(\d+)$/.exec(str(list[j]));
                    if (
                        !n ||
                        n[1] !== m[1] ||
                        parseInt(n[2], 10) !== parseInt(prev[2], 10) + 1 ||
                        (n[2].charAt(0) === '0' && n[2].length > 1) !== (m[2].charAt(0) === '0' && m[2].length > 1)
                    ) {
                        break;
                    }
                    j++;
                }
            }
            if (j - i >= 2) {
                parts.push(list[i] + '...' + list[j]);
            } else {
                for (var k = i; k <= j; k++) parts.push(list[k]);
            }
            i = j + 1;
        }
        // a single repeated value collapses to one value
        if (
            list.length > 1 &&
            list.every(function (v) {
                return v === list[0];
            })
        ) {
            return str(list[0]);
        }
        return parts.join(',');
    }

    // ---------------------------------------------------------------- topic patterns

    /** Variable names used in a topic pattern, lower-cased, in order of appearance. */
    function patternVars(pattern) {
        var out = [];
        var re = /\{([^}\/]+)\}/g;
        var m;
        while ((m = re.exec(str(pattern)))) {
            var k = m[1].trim().toLowerCase();
            if (k && out.indexOf(k) < 0) out.push(k);
        }
        return out;
    }

    function escapeRx(s) {
        return str(s).replace(/[-[\]()+?.,\\^$|#]/g, '\\$&');
    }

    /**
     * Matches a topic against a pattern using the same rules as the runtime
     * (literal text, '*' = any characters, {var} = [\w. ]+).
     * @returns {Object|null} captured values by lower-cased variable name
     */
    function matchTopic(pattern, topic) {
        if (!pattern || typeof topic !== 'string') return null;
        var names = [];
        var rx = escapeRx(pattern)
            .replace(/\*/g, '.*')
            .replace(/\{([^}\/]*)\}/g, function (all, name) {
                names.push(name.trim().toLowerCase());
                return '([\\w\\. ]+)';
            });
        var m;
        try {
            m = new RegExp('^' + rx + '$').exec(topic);
        } catch (e) {
            return null;
        }
        if (!m) return null;
        var caps = {};
        names.forEach(function (n, i) {
            caps[n] = m[i + 1];
        });
        return caps;
    }

    /** Substitutes instance parameters into a pattern; unset variables stay as {var}. */
    function resolvePattern(pattern, params) {
        var lower = {};
        Object.keys(params || {}).forEach(function (k) {
            lower[k.toLowerCase()] = params[k];
        });
        return str(pattern).replace(/\{([^}\/]+)\}/g, function (all, name) {
            var v = lower[name.trim().toLowerCase()];
            return isBlank(v) ? all : str(v);
        });
    }

    /** Instance id exactly as the runtime builds it: sorted variable names, '.<var><value>' each. */
    function instanceId(params, varNames) {
        var keys = (varNames || Object.keys(params || {})).slice().sort();
        return keys
            .map(function (k) {
                return '.' + k + params[k];
            })
            .join('');
    }

    // ---------------------------------------------------------------- model

    function emptyModel() {
        return { v: 2, expression: '{name}', vars: [], page: {}, groups: [], rows: [] };
    }

    function normalize(model) {
        var m = model && model.v === 2 ? clone(model) : emptyModel();
        m.expression = str(m.expression);
        m.vars = (m.vars || [])
            .filter(function (v) {
                return v && !isBlank(v.k);
            })
            .map(function (v) {
                return { k: str(v.k).trim(), scope: SCOPES.indexOf(v.scope) >= 0 ? v.scope : 'row' };
            });
        m.page = m.page || {};
        m.groups = (m.groups || []).map(function (g) {
            return { id: str(g.id).trim(), vals: g.vals || {} };
        });
        m.rows = (m.rows || []).map(function (r) {
            return { name: str(r.name), group: str(r.group), template: str(r.template), vals: r.vals || {} };
        });
        return m;
    }

    function findVar(model, k) {
        var lk = str(k).toLowerCase();
        for (var i = 0; i < model.vars.length; i++) {
            if (model.vars[i].k.toLowerCase() === lk) return model.vars[i];
        }
        return null;
    }

    /**
     * Adds variables that widget patterns use but the model lacks (as row-scoped).
     * Returns the list of model variables no pattern uses (for a warning).
     */
    function syncVars(model, detected) {
        (detected || []).forEach(function (k) {
            if (!findVar(model, k)) model.vars.push({ k: k, scope: 'row' });
        });
        var lowerDetected = (detected || []).map(function (k) {
            return k.toLowerCase();
        });
        return model.vars
            .filter(function (v) {
                return lowerDetected.indexOf(v.k.toLowerCase()) < 0;
            })
            .map(function (v) {
                return v.k;
            });
    }

    /**
     * Moves a variable to another scope, carrying values over where it can.
     */
    function setScope(model, k, scope) {
        var v = findVar(model, k);
        if (!v || v.scope === scope || SCOPES.indexOf(scope) < 0) return model;
        var old = v.scope;
        var groupOf = function (id) {
            return model.groups.filter(function (g) {
                return g.id === id;
            })[0];
        };
        if (scope === 'row') {
            model.rows.forEach(function (r) {
                var g = groupOf(r.group);
                r.vals[v.k] = old === 'page' ? str(model.page[v.k]) : g ? str(g.vals[v.k]) : '';
            });
        } else if (scope === 'group') {
            model.groups.forEach(function (g) {
                if (old === 'page') {
                    g.vals[v.k] = str(model.page[v.k]);
                    return;
                }
                var rows = model.rows.filter(function (r) {
                    return r.group === g.id;
                });
                var values = [];
                rows.forEach(function (r) {
                    var l = parseList(r.vals[v.k]).list || [];
                    values = values.concat(l);
                });
                var uniq = values.filter(function (x, i) {
                    return values.indexOf(x) === i;
                });
                g.vals[v.k] = uniq.length === 1 ? uniq[0] : '';
            });
        } else {
            var first = '';
            if (old === 'group' && model.groups[0]) first = str(model.groups[0].vals[v.k]);
            if (old === 'row' && model.rows[0]) first = (parseList(model.rows[0].vals[v.k]).list || [''])[0];
            model.page[v.k] = first;
        }
        v.scope = scope;
        return model;
    }

    function hasNameToken(expression) {
        return /\{(name|x)\}/i.test(str(expression));
    }

    function instanceLabel(expression, name) {
        return str(expression).replace(/\{(name|x)\}/gi, name);
    }

    /**
     * Expands a model into instances and validates it.
     *
     * @param {Object} model - v2 model
     * @param {Object} [ctx]
     * @param {boolean} [ctx.templated] - rows choose a template (inherited pages)
     * @param {string}  [ctx.defaultTemplate] - template for rows without one
     * @param {Object}  [ctx.templateLabels] - template id -> label (for messages)
     * @returns {{instances: Object[], rows: Object[], issues: Object[], varNames: string[]}}
     */
    function resolve(model, ctx) {
        ctx = ctx || {};
        model = normalize(model);
        var issues = [];
        var add = function (level, msg, row) {
            issues.push({ level: level, msg: msg, row: row === undefined ? null : row });
        };
        var varNames = model.vars.map(function (v) {
            return v.k;
        });
        var pageVars = model.vars.filter(function (v) {
            return v.scope === 'page';
        });
        var groupVars = model.vars.filter(function (v) {
            return v.scope === 'group';
        });
        var rowVars = model.vars.filter(function (v) {
            return v.scope === 'row';
        });

        if (!hasNameToken(model.expression)) add('error', 'Instance Name Expression must include {name}');

        pageVars.forEach(function (v) {
            if (isBlank(model.page[v.k])) add('error', v.k + ' (whole page) is not set');
        });

        var groupMap = {};
        model.groups.forEach(function (g, gi) {
            if (isBlank(g.id)) add('error', 'Group ' + (gi + 1) + ' has no name');
            else if (groupMap[g.id]) add('error', 'Group name "' + g.id + '" is used twice');
            else groupMap[g.id] = g;
            groupVars.forEach(function (v) {
                if (isBlank(g.vals[v.k])) add('error', v.k + ' is not set for group ' + (g.id || gi + 1));
            });
        });

        var instances = [];
        var rows = model.rows.map(function (r, ri) {
            var msgs = [];
            var names = parseList(r.name);
            if (names.err) msgs.push('names: ' + names.err);
            var n = names.list ? names.list.length : 0;
            var lists = {};
            rowVars.forEach(function (v) {
                var l = parseList(r.vals[v.k]);
                lists[v.k] = l;
                if (l.err) msgs.push(v.k + ': ' + l.err);
                else if (n && l.list.length !== 1 && l.list.length !== n) {
                    msgs.push(v.k + ' has ' + l.list.length + ' values, names has ' + n);
                }
            });
            var g = groupMap[r.group];
            if (groupVars.length && !g) {
                msgs.push(
                    (isBlank(r.group) ? 'no group' : 'group "' + r.group + '" does not exist') +
                        ', so ' +
                        groupVars
                            .map(function (v) {
                                return v.k;
                            })
                            .join(', ') +
                        ' not set'
                );
            }
            var template = r.template || ctx.defaultTemplate || '';
            if (ctx.templated && !template) msgs.push('no template');

            var start = instances.length;
            for (var i = 0; i < n; i++) {
                var params = {};
                pageVars.forEach(function (v) {
                    params[v.k] = str(model.page[v.k]);
                });
                groupVars.forEach(function (v) {
                    params[v.k] = g ? str(g.vals[v.k]) : '';
                });
                rowVars.forEach(function (v) {
                    var l = lists[v.k].list;
                    params[v.k] = !l ? '' : l.length === 1 ? l[0] : str(l[i]);
                });
                var name = names.list[i];
                instances.push({
                    name: name,
                    label: instanceLabel(model.expression, name),
                    params: params,
                    template: template,
                    row: ri,
                    group: r.group,
                    id: instanceId(params, varNames),
                    ok: msgs.length === 0,
                });
            }
            msgs.forEach(function (m) {
                add('error', 'Row ' + (ri + 1) + ' (' + (r.name || 'no names') + '): ' + m, ri);
            });
            return { msgs: msgs, start: start, end: instances.length, count: instances.length - start, template: template };
        });

        var seenName = {};
        var seenId = {};
        instances.forEach(function (it) {
            if (seenName[it.label]) {
                add('error', it.label + ' appears more than once', it.row);
                rows[it.row].dupName = rows[it.row].dupName || it.label;
            } else seenName[it.label] = it;
            if (!it.ok) return;
            var key = it.id + '|' + it.template;
            if (seenId[key]) {
                add('error', it.label + ' has the same values as ' + seenId[key].label + ' (they would share widget IDs)', it.row);
                rows[it.row].dupOf = rows[it.row].dupOf || it.label + ' = ' + seenId[key].label;
            } else seenId[key] = it;
        });

        if (!model.rows.length) add('error', 'Add at least one row');

        return { instances: instances, rows: rows, issues: issues, varNames: varNames, model: model };
    }

    // ---------------------------------------------------------------- legacy conversion

    /**
     * Builds the legacy `expression` and `instances` the runtime consumes. One legacy entry per row;
     * rows with errors are left out so a half-finished row never routes messages.
     * Each entry also carries `templates` (per instance), `idx` (global order) and `strict: true`.
     */
    function toLegacy(model, ctx) {
        var res = resolve(model, ctx);
        var entries = [];
        res.rows.forEach(function (row, ri) {
            if (row.msgs.length) return;
            var insts = res.instances.slice(row.start, row.end);
            if (!insts.length) return;
            var input = res.varNames.map(function (k) {
                return {
                    variable: k,
                    values: insts
                        .map(function (it) {
                            return it.params[k];
                        })
                        .join(','),
                };
            });
            var entry = {
                names: {
                    input: insts
                        .map(function (it) {
                            return it.name;
                        })
                        .join(','),
                    _arr: insts.map(function (it) {
                        return it.name;
                    }),
                },
                param: {
                    input: input,
                    _arr: insts.map(function (it) {
                        return clone(it.params);
                    }),
                },
                idx: insts.map(function (it, j) {
                    return row.start + j;
                }),
                strict: true,
            };
            if (ctx && ctx.templated) {
                entry.templates = insts.map(function (it) {
                    return it.template;
                });
            }
            entries.push(entry);
        });
        var expr = str(res.model.expression).replace(/\{name\}/gi, '{x}');
        return { expression: expr, instances: entries };
    }

    function flattenLegacy(instances) {
        var flat = [];
        (instances || []).forEach(function (inst) {
            if (!inst || !inst.names || !inst.param) return;
            var names = inst.names._arr || [];
            var params = inst.param._arr || [];
            names.forEach(function (n, i) {
                flat.push({ name: str(n), params: params[i] || {} });
            });
        });
        return flat;
    }

    /**
     * Converts a legacy expression + instances into a v2 model, suggesting where each variable is set:
     * the same value everywhere -> whole page; values that always change together -> group; else row.
     */
    function fromLegacy(expression, instances, template) {
        var model = emptyModel();
        model.expression = str(expression).replace(/\{x\}/gi, '{name}') || '{name}';
        var flat = flattenLegacy(instances);
        var vars = [];
        (instances || []).forEach(function (inst) {
            ((inst && inst.param && inst.param.input) || []).forEach(function (p) {
                if (p && !isBlank(p.variable) && vars.indexOf(p.variable) < 0) vars.push(p.variable);
            });
        });
        if (!flat.length) {
            model.vars = vars.map(function (k) {
                return { k: k, scope: 'row' };
            });
            return model;
        }
        var col = function (k) {
            return flat.map(function (f) {
                return str(f.params[k]);
            });
        };
        var distinct = function (arr) {
            return arr.filter(function (x, i) {
                return arr.indexOf(x) === i;
            });
        };
        var constant = vars.filter(function (k) {
            return distinct(col(k)).length === 1;
        });
        var varying = vars.filter(function (k) {
            return constant.indexOf(k) < 0;
        });
        // two varying variables "change together" when their values map one-to-one and repeat
        var together = function (a, b) {
            var ca = col(a),
                cb = col(b),
                ab = {},
                ba = {};
            for (var i = 0; i < ca.length; i++) {
                if (ab[ca[i]] !== undefined && ab[ca[i]] !== cb[i]) return false;
                if (ba[cb[i]] !== undefined && ba[cb[i]] !== ca[i]) return false;
                ab[ca[i]] = cb[i];
                ba[cb[i]] = ca[i];
            }
            return distinct(ca).length < ca.length;
        };
        var groupVars = varying.filter(function (a) {
            return varying.some(function (b) {
                return b !== a && together(a, b);
            });
        });
        // keep one cluster only (the first variable's partners), so a group is well defined
        if (groupVars.length) {
            var lead = groupVars[0];
            groupVars = groupVars.filter(function (b) {
                return b === lead || together(lead, b);
            });
        }
        var rowVars = varying.filter(function (k) {
            return groupVars.indexOf(k) < 0;
        });

        model.vars = vars.map(function (k) {
            return {
                k: k,
                scope: constant.indexOf(k) >= 0 ? 'page' : groupVars.indexOf(k) >= 0 ? 'group' : 'row',
            };
        });
        constant.forEach(function (k) {
            model.page[k] = str(flat[0].params[k]);
        });

        var groupKey = function (f) {
            return groupVars
                .map(function (k) {
                    return str(f.params[k]);
                })
                .join('|');
        };
        var groupIds = {};
        if (groupVars.length) {
            flat.forEach(function (f) {
                var key = groupKey(f);
                if (groupIds[key]) return;
                var id = groupVars
                    .map(function (k) {
                        return k + '=' + str(f.params[k]);
                    })
                    .join(' ');
                var vals = {};
                groupVars.forEach(function (k) {
                    vals[k] = str(f.params[k]);
                });
                groupIds[key] = id;
                model.groups.push({ id: id, vals: vals });
            });
        }

        // consecutive instances in the same group become one row
        var runs = [];
        flat.forEach(function (f) {
            var gid = groupVars.length ? groupIds[groupKey(f)] : '';
            var last = runs[runs.length - 1];
            if (last && last.group === gid) last.items.push(f);
            else runs.push({ group: gid, items: [f] });
        });
        model.rows = runs.map(function (run) {
            var vals = {};
            rowVars.forEach(function (k) {
                vals[k] = compressList(
                    run.items.map(function (f) {
                        return str(f.params[k]);
                    })
                );
            });
            return {
                name: compressList(
                    run.items.map(function (f) {
                        return f.name;
                    })
                ),
                group: run.group,
                template: str(template),
                vals: vals,
            };
        });
        return model;
    }

    /**
     * Appends instances ({name, params, template}) to a model using the model's scopes: group values
     * pick (or create) a group, consecutive instances in one group with one template become a row.
     * Variables the model lacks are added as row variables.
     * @returns {{rows: number, warnings: string[]}}
     */
    function appendInstances(model, list, defaultTemplate) {
        var warnings = [];
        (list || []).forEach(function (it) {
            Object.keys(it.params || {}).forEach(function (k) {
                if (!findVar(model, k)) {
                    model.vars.push({ k: k, scope: 'row' });
                    model.rows.forEach(function (r) {
                        r.vals[k] = r.vals[k] || '';
                    });
                }
            });
        });
        var valueOf = function (it, k) {
            var keys = Object.keys(it.params || {});
            for (var i = 0; i < keys.length; i++) {
                if (keys[i].toLowerCase() === k.toLowerCase()) return str(it.params[keys[i]]);
            }
            return '';
        };
        var pageVars = model.vars.filter(function (v) {
            return v.scope === 'page';
        });
        var groupVars = model.vars.filter(function (v) {
            return v.scope === 'group';
        });
        var rowVars = model.vars.filter(function (v) {
            return v.scope === 'row';
        });
        var runs = [];
        (list || []).forEach(function (it) {
            var mismatch = pageVars.filter(function (v) {
                return !isBlank(model.page[v.k]) && valueOf(it, v.k) !== str(model.page[v.k]);
            });
            if (mismatch.length) {
                warnings.push(
                    str(it.name) +
                        ': ' +
                        mismatch
                            .map(function (v) {
                                return v.k + '=' + valueOf(it, v.k);
                            })
                            .join(', ') +
                        " differs from this page's value, skipped"
                );
                return;
            }
            pageVars.forEach(function (v) {
                if (isBlank(model.page[v.k])) model.page[v.k] = valueOf(it, v.k);
            });
            var gid = '';
            if (groupVars.length) {
                var g = model.groups.filter(function (g) {
                    return groupVars.every(function (v) {
                        return str(g.vals[v.k]) === valueOf(it, v.k);
                    });
                })[0];
                if (!g) {
                    var vals = {};
                    groupVars.forEach(function (v) {
                        vals[v.k] = valueOf(it, v.k);
                    });
                    g = {
                        id: groupVars
                            .map(function (v) {
                                return v.k + '=' + valueOf(it, v.k);
                            })
                            .join(' '),
                        vals: vals,
                    };
                    model.groups.push(g);
                }
                gid = g.id;
            }
            var tpl = str(it.template || defaultTemplate);
            var last = runs[runs.length - 1];
            if (last && last.group === gid && last.template === tpl) last.items.push(it);
            else runs.push({ group: gid, template: tpl, items: [it] });
        });
        runs.forEach(function (run) {
            var vals = {};
            rowVars.forEach(function (v) {
                vals[v.k] = compressList(
                    run.items.map(function (it) {
                        return valueOf(it, v.k);
                    })
                );
            });
            model.rows.push({
                name: compressList(
                    run.items.map(function (it) {
                        return str(it.name);
                    })
                ),
                group: run.group,
                template: run.template,
                vals: vals,
            });
        });
        return { rows: runs.length, warnings: warnings };
    }

    // ---------------------------------------------------------------- discovery analysis

    /**
     * Sorts discovery data for a resolved model into what the dialog shows.
     *
     * @param {Object} res - result of resolve()
     * @param {Object} data - { since, seen: {instanceId: {n,last,topic}}, unmatched: {key: {vals,n,first,last,topic}} }
     *                        merged across the templates the page uses
     * @param {Object} opts - { now, silentAfterMs, muted: {label:true} }
     */
    function analyzeDiscovery(res, data, opts) {
        opts = opts || {};
        var now = opts.now || Date.now();
        var thr = opts.silentAfterMs || 15 * 60 * 1000;
        var muted = opts.muted || {};
        var model = res.model;
        data = data || {};
        var seen = data.seen || {};
        var unmatched = data.unmatched || {};
        var lowerVars = res.varNames.map(function (k) {
            return k.toLowerCase();
        });
        var keyOfLower = {};
        res.varNames.forEach(function (k) {
            keyOfLower[k.toLowerCase()] = k;
        });

        var receiving = [];
        var silent = [];
        res.instances.forEach(function (it) {
            if (!it.ok) return;
            var s = seen[it.id];
            var entry = {
                label: it.label,
                template: it.template,
                params: it.params,
                row: it.row,
                n: s ? s.n : 0,
                last: s ? s.last : null,
                topic: s ? s.topic : '',
                ago: s ? now - s.last : null,
            };
            if (s && now - s.last <= thr) receiving.push(entry);
            else {
                entry.kind = muted[it.label] ? 'muted' : s ? 'stopped' : 'never';
                silent.push(entry);
            }
        });

        // unmatched value sets that agree with this page's whole-page values and are not already an
        // instance (a topic for an instance of one template also reaches the other templates' widgets)
        var pageVars = model.vars.filter(function (v) {
            return v.scope === 'page';
        });
        var configured = {};
        res.instances.forEach(function (it) {
            configured[instanceId(it.params, res.varNames)] = true;
        });
        var sets = Object.keys(unmatched)
            .map(function (key) {
                var u = unmatched[key];
                var vals = {};
                Object.keys(u.vals || {}).forEach(function (lk) {
                    var k = keyOfLower[lk.toLowerCase()] || lk;
                    vals[k] = str(u.vals[lk]);
                });
                return { key: key, vals: vals, n: u.n, first: u.first, last: u.last, topic: u.topic };
            })
            .filter(function (s) {
                var complete = lowerVars.every(function (lk) {
                    return s.vals[keyOfLower[lk]] !== undefined;
                });
                return (
                    complete &&
                    !configured[instanceId(s.vals, res.varNames)] &&
                    pageVars.every(function (v) {
                        return str(s.vals[v.k]) === str(model.page[v.k]);
                    })
                );
            });

        // close matches: a silent instance whose row values match an unmatched set that differs only in
        // group-scoped values (usually the row is in the wrong group)
        var closeMatches = [];
        var usedSets = {};
        silent.forEach(function (si) {
            if (si.kind === 'muted') return;
            var best = null;
            sets.forEach(function (s) {
                var diff = res.varNames.filter(function (k) {
                    return str(s.vals[k]) !== str(si.params[k]);
                });
                var rowVarsSame = model.vars
                    .filter(function (v) {
                        return v.scope === 'row';
                    })
                    .every(function (v) {
                        return diff.indexOf(v.k) < 0;
                    });
                var groupOnly =
                    diff.length > 0 &&
                    diff.every(function (k) {
                        var v = findVar(model, k);
                        return v && v.scope === 'group';
                    });
                if (groupOnly && rowVarsSame) {
                    if (!best || diff.length < best.diff.length) best = { set: s, diff: diff };
                }
            });
            if (best) {
                usedSets[best.set.key] = true;
                var groupVars = model.vars.filter(function (v) {
                    return v.scope === 'group';
                });
                var targetGroup = null;
                if (groupVars.length) {
                    targetGroup =
                        model.groups.filter(function (g) {
                            return groupVars.every(function (v) {
                                return str(g.vals[v.k]) === str(best.set.vals[v.k]);
                            });
                        })[0] || null;
                }
                var rowCount = res.rows[si.row] ? res.rows[si.row].count : 0;
                closeMatches.push({
                    instance: si,
                    set: best.set,
                    diff: best.diff,
                    fixGroup: targetGroup && rowCount === 1 && best.diff.every(function (k) {
                        var v = findVar(model, k);
                        return v && v.scope === 'group';
                    }) ? targetGroup.id : null,
                });
            }
        });

        // suggested rows: remaining sets grouped by group values, runs of a counting row variable
        var groupVars = model.vars.filter(function (v) {
            return v.scope === 'group';
        });
        var rowVars = model.vars.filter(function (v) {
            return v.scope === 'row';
        });
        var buckets = {};
        sets.forEach(function (s) {
            if (usedSets[s.key]) return;
            var gkey = groupVars
                .map(function (v) {
                    return str(s.vals[v.k]);
                })
                .join('|');
            (buckets[gkey] = buckets[gkey] || []).push(s);
        });
        var suggestions = [];
        Object.keys(buckets).forEach(function (gkey) {
            var list = buckets[gkey];
            var sample = list[0];
            var group = groupVars.length
                ? model.groups.filter(function (g) {
                      return groupVars.every(function (v) {
                          return str(g.vals[v.k]) === str(sample.vals[v.k]);
                      });
                  })[0] || null
                : null;
            var sortKey = rowVars.length ? rowVars[0].k : null;
            list.sort(function (a, b) {
                if (!sortKey) return 0;
                var na = parseFloat(a.vals[sortKey]),
                    nb = parseFloat(b.vals[sortKey]);
                if (!isNaN(na) && !isNaN(nb)) return na - nb;
                return str(a.vals[sortKey]).localeCompare(str(b.vals[sortKey]));
            });
            var vals = {};
            rowVars.forEach(function (v) {
                vals[v.k] = compressList(
                    list.map(function (s) {
                        return str(s.vals[v.k]);
                    })
                );
            });
            var groupVals = {};
            groupVars.forEach(function (v) {
                groupVals[v.k] = str(sample.vals[v.k]);
            });
            suggestions.push({
                key: gkey,
                group: group ? group.id : '',
                groupVals: groupVals,
                newGroup: groupVars.length > 0 && !group,
                vals: vals,
                sets: list,
                count: list.length,
            });
        });

        return { receiving: receiving, silent: silent, closeMatches: closeMatches, suggestions: suggestions, since: data.since || null };
    }

    return {
        SCOPES: SCOPES,
        parseList: parseList,
        compressList: compressList,
        patternVars: patternVars,
        matchTopic: matchTopic,
        resolvePattern: resolvePattern,
        instanceId: instanceId,
        emptyModel: emptyModel,
        normalize: normalize,
        syncVars: syncVars,
        setScope: setScope,
        hasNameToken: hasNameToken,
        instanceLabel: instanceLabel,
        resolve: resolve,
        toLegacy: toLegacy,
        fromLegacy: fromLegacy,
        flattenLegacy: flattenLegacy,
        appendInstances: appendInstances,
        findVar: findVar,
        analyzeDiscovery: analyzeDiscovery,
    };
});
