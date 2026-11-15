/**
 * Unified-RED Multi Page instance table — Node-RED editor UI.
 *
 * Mounted by ur_page.html into the page's edit dialog:
 *
 *   var editor = URMultiPageEditor.mount($('#ur-mp-editor'), {
 *       node: node,                                  // the ur_page node being edited
 *       getPageType: function () { ... },            // 'multi' | 'inherited'
 *       getDefaultTemplate: function () { ... },     // referenced page id (inherited pages)
 *       expressionInput: $('#node-config-input-expression'),
 *   });
 *   editor.getModel();   // v2 model to save
 *   editor.getContext(); // context for URMultiPage.resolve / toLegacy
 *   editor.refresh();    // after page type or referenced page changes
 *
 * Depends on window.URMultiPage (ur_multipage.js), jQuery, jQuery UI and the Node-RED editor API.
 */
(function (root) {
    'use strict';

    var MP = root.URMultiPage;

    function esc(s) {
        return String(s === undefined || s === null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function agoText(ms) {
        if (ms === null || ms === undefined) return 'never';
        var s = Math.round(ms / 1000);
        if (s < 60) return s + ' s ago';
        if (s < 3600) return Math.round(s / 60) + ' min ago';
        return Math.floor(s / 3600) + ' h ' + Math.round((s % 3600) / 60) + ' min ago';
    }

    var CSS =
        '.ur-mp{font-size:13px;color:#333;display:flex;flex-direction:column;gap:12px;margin-top:4px}' +
        '.ur-mp *{box-sizing:border-box}' +
        '.ur-mp-box{border:1px solid #d9d9d9;border-radius:4px;padding:10px 12px;display:flex;flex-direction:column;gap:8px}' +
        '.ur-mp-h{font-weight:600;font-size:13px;margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}' +
        '.ur-mp-h small{font-weight:400;color:#666}' +
        '.ur-mp-muted{color:#666;font-size:12px}' +
        '.ur-mp-mono{font-family:Menlo,Consolas,monospace;font-size:12px}' +
        '.ur-mp input[type=text],.ur-mp input[type=search],.ur-mp select{width:100%;height:28px;padding:0 6px;margin:0;font-size:13px}' +
        '.ur-mp input.ur-mp-mono{font-family:Menlo,Consolas,monospace;font-size:12px}' +
        '.ur-mp-chips{display:flex;gap:6px;flex-wrap:wrap}' +
        '.ur-mp-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 4px 3px 10px;border:1px solid #c7c7c7;border-radius:4px}' +
        '.ur-mp-chip select{width:auto;height:24px}' +
        '.ur-mp-grid{display:grid;gap:6px 8px;align-items:center}' +
        '.ur-mp-table{border:1px solid #d9d9d9;border-radius:4px;overflow-x:auto}' +
        '.ur-mp-row{display:grid;gap:6px;align-items:center;padding:4px 8px;border-bottom:1px solid #eee;min-width:620px}' +
        '.ur-mp-row.ur-mp-head{background:#f7f7f7;font-size:12px;font-weight:600;color:#555}' +
        '.ur-mp-row.ur-mp-err{background:#fdf6f5}' +
        '.ur-mp-ok{color:#1f6f3f}.ur-mp-bad{color:#b3261e}.ur-mp-warn{color:#7a4a00}' +
        '.ur-mp-summary{padding:8px 10px;border-radius:3px;font-size:12px}' +
        '.ur-mp-summary.ok{background:#eef7f1;color:#1f5f36;border:1px solid #cfe6d7}' +
        '.ur-mp-summary.bad{background:#fdf1f0;color:#8c1d18;border:1px solid #f0c9c5}' +
        '.ur-mp-summary ul{margin:4px 0 0 16px;padding:0}' +
        '.ur-mp-insts{display:flex;gap:4px;flex-wrap:wrap;padding:2px 8px 8px 44px;min-width:620px}' +
        '.ur-mp-inst{border:1px solid #c7c7c7;background:#fff;border-radius:12px;padding:1px 8px;font-size:11px;cursor:pointer;font-family:Menlo,Consolas,monospace}' +
        '.ur-mp-inst.sel{border-color:#8fb6e3;background:#e8f1fb}' +
        '.ur-mp-code{display:block;background:#fafafa;border:1px solid #eee;border-radius:3px;padding:4px 6px;font-family:Menlo,Consolas,monospace;font-size:12px;overflow-x:auto;white-space:nowrap}' +
        '.ur-mp-code b{color:#1d4f8c;background:#e8f1fb;font-weight:600}' +
        '.ur-mp-code i{color:#8c1d18;background:#fbe1de;font-style:normal;font-weight:600}' +
        '.ur-mp-icon{width:26px;height:26px;padding:0;text-align:center}' +
        '.ur-mp-tabs{display:flex;gap:0;border-bottom:1px solid #d9d9d9;margin-bottom:10px}' +
        '.ur-mp-tab{border:none;background:none;padding:8px 14px;border-bottom:3px solid transparent;font-weight:600;color:#666;cursor:pointer}' +
        '.ur-mp-tab.on{border-bottom-color:#ad1625;color:#333}' +
        '.ur-mp-card{border:1px solid #d9d9d9;border-radius:4px;padding:8px 10px;margin-bottom:8px;display:flex;flex-direction:column;gap:6px}' +
        '.ur-mp-card.warn{border-color:#f0d3a3;background:#fffaf2}';

    function injectCss() {
        if (document.getElementById('ur-mp-css')) return;
        var el = document.createElement('style');
        el.id = 'ur-mp-css';
        el.textContent = CSS;
        document.head.appendChild(el);
    }

    // ------------------------------------------------------------ Node-RED lookups

    function folderPath(folderId) {
        var parts = [];
        var guard = 0;
        var f = folderId ? RED.nodes.node(folderId) : null;
        while (f && guard++ < 20) {
            parts.unshift(f.name || 'folder');
            f = f.folder ? RED.nodes.node(f.folder) : null;
        }
        return parts.join(' › ');
    }

    function pageLabel(id) {
        var p = id ? RED.nodes.node(id) : null;
        if (!p) return id ? '(missing page)' : '';
        var fp = folderPath(p.folder);
        return (fp ? fp + ' › ' : '') + (p.name || 'page');
    }

    /** Multi pages that can serve as row templates. */
    function templatePages(selfId) {
        var out = [];
        RED.nodes.eachConfig(function (n) {
            if (n.type === 'ur_page' && n.id !== selfId && (n.pageType === 'multi' || (!n.pageType && n.isMulti))) {
                out.push({ id: n.id, label: pageLabel(n.id) });
            }
        });
        out.sort(function (a, b) {
            return a.label.localeCompare(b.label);
        });
        return out;
    }

    /** Pages with instances that rows can be imported from. */
    function importablePages(selfId) {
        var out = [];
        RED.nodes.eachConfig(function (n) {
            if (n.type !== 'ur_page' || n.id === selfId) return;
            var multi = n.pageType === 'multi' || (n.pageType === 'inherited' && n.isMulti) || (!n.pageType && n.isMulti);
            if (!multi || n.inheritInst) return;
            var count = n.multi ? MP.resolve(n.multi).instances.length : MP.flattenLegacy(n.instances).length;
            if (count) out.push({ id: n.id, label: pageLabel(n.id), count: count, node: n });
        });
        out.sort(function (a, b) {
            return a.label.localeCompare(b.label);
        });
        return out;
    }

    /** Topic patterns of widgets placed on the given pages: { pageId: [pattern, ...] } */
    function patternsByPage(pageIds) {
        var out = {};
        pageIds.forEach(function (id) {
            out[id] = [];
        });
        RED.nodes.eachNode(function (n) {
            if (!n.topicPattern || !n.tab) return;
            var tab = RED.nodes.node(n.tab);
            var group = tab && tab.group ? RED.nodes.node(tab.group) : null;
            var pageId = group && group.page;
            if (pageId && out[pageId] && out[pageId].indexOf(n.topicPattern) < 0) out[pageId].push(n.topicPattern);
        });
        return out;
    }

    // ------------------------------------------------------------ editor

    function mount($container, opts) {
        injectCss();
        var node = opts.node;
        var state = {
            open: {},
            sel: 0,
            testTopic: '',
            muted: {},
        };

        function pageType() {
            return opts.getPageType ? opts.getPageType() : node.pageType;
        }
        function templated() {
            return pageType() === 'inherited';
        }
        function defaultTemplate() {
            var t = opts.getDefaultTemplate ? opts.getDefaultTemplate() : node.refPage;
            return t && t !== 'none' ? t : '';
        }
        function ctx() {
            return { templated: templated(), defaultTemplate: defaultTemplate() };
        }

        // ---- initial model
        var model;
        if (node.multi && node.multi.v === 2) {
            model = MP.normalize(node.multi);
        } else {
            model = MP.fromLegacy(node.expression || '', node.instances || [], '');
            if (!model.rows.length) model.rows.push({ name: '', group: '', template: '', vals: {} });
        }
        if (opts.expressionInput) {
            opts.expressionInput.val(model.expression);
            opts.expressionInput.off('.urmp').on('input.urmp change.urmp', function () {
                model.expression = $(this).val();
                scheduleStatus();
            });
        }

        var detected = { vars: [], patterns: {}, unused: [] };

        function scan() {
            var ids = [];
            if (templated()) {
                if (defaultTemplate()) ids.push(defaultTemplate());
                model.rows.forEach(function (r) {
                    if (r.template && ids.indexOf(r.template) < 0) ids.push(r.template);
                });
            } else {
                ids.push(node.id);
            }
            var byPage = patternsByPage(ids);
            var vars = [];
            Object.keys(byPage).forEach(function (id) {
                byPage[id].forEach(function (p) {
                    MP.patternVars(p).forEach(function (k) {
                        if (vars.indexOf(k) < 0) vars.push(k);
                    });
                });
            });
            detected.patterns = byPage;
            detected.vars = vars;
            detected.unused = MP.syncVars(model, vars);
            model.rows.forEach(function (r) {
                model.vars.forEach(function (v) {
                    if (v.scope === 'row' && r.vals[v.k] === undefined) r.vals[v.k] = '';
                });
            });
        }

        function allPatterns() {
            var out = [];
            Object.keys(detected.patterns).forEach(function (id) {
                detected.patterns[id].forEach(function (p) {
                    if (out.indexOf(p) < 0) out.push(p);
                });
            });
            return out;
        }

        function patternsFor(template) {
            if (!templated()) return detected.patterns[node.id] || [];
            return detected.patterns[template || defaultTemplate()] || [];
        }

        // ---- rendering

        function scopeOptions(scope) {
            return [
                ['page', 'Whole page'],
                ['group', 'Per group'],
                ['row', 'Per row'],
            ]
                .map(function (o) {
                    return '<option value="' + o[0] + '"' + (o[0] === scope ? ' selected' : '') + '>' + o[1] + '</option>';
                })
                .join('');
        }

        function rowColumns() {
            var rowVars = model.vars.filter(function (v) {
                return v.scope === 'row';
            });
            var hasGroups = model.vars.some(function (v) {
                return v.scope === 'group';
            });
            var cols = ['26px', 'minmax(120px,1.4fr)'];
            rowVars.forEach(function () {
                cols.push('minmax(70px,0.8fr)');
            });
            if (hasGroups) cols.push('minmax(80px,0.7fr)');
            if (templated()) cols.push('minmax(120px,1.2fr)');
            cols.push('minmax(140px,1.6fr)', '26px');
            return { css: cols.join(' '), rowVars: rowVars, hasGroups: hasGroups };
        }

        function render() {
            scan();
            var html = '<div class="ur-mp">';

            // Variables
            var pats = allPatterns();
            html += '<div class="ur-mp-box"><div class="ur-mp-h"><span>Variables <small>— names found in widget topic patterns</small></span></div>';
            if (pats.length) {
                html +=
                    '<div class="ur-mp-muted">Patterns: ' +
                    pats
                        .slice(0, 6)
                        .map(function (p) {
                            return '<span class="ur-mp-mono">' + esc(p) + '</span>';
                        })
                        .join(' · ') +
                    (pats.length > 6 ? ' · +' + (pats.length - 6) + ' more' : '') +
                    '</div>';
            } else {
                html +=
                    '<div class="ur-mp-muted">No widget on ' +
                    (templated() ? 'the referenced template pages' : 'this page') +
                    ' has a topic pattern yet. Add variables below, or add widgets with topic patterns first.</div>';
            }
            html += '<div class="ur-mp-muted">Choose where each value is set.</div><div class="ur-mp-chips">';
            model.vars.forEach(function (v, vi) {
                var unused = detected.unused.indexOf(v.k) >= 0;
                html +=
                    '<span class="ur-mp-chip"' +
                    (unused ? ' style="border-color:#f0d3a3;background:#fffaf2" title="No widget topic pattern uses this variable"' : '') +
                    '><b class="ur-mp-mono">' +
                    esc(v.k) +
                    '</b><select data-scope="' +
                    vi +
                    '" aria-label="Where ' +
                    esc(v.k) +
                    ' is set">' +
                    scopeOptions(v.scope) +
                    '</select>' +
                    (unused
                        ? '<button type="button" class="editor-button editor-button-small" data-delvar="' + vi + '" title="Remove (not used by any pattern)"><i class="fa fa-times"></i></button>'
                        : '') +
                    '</span>';
            });
            html +=
                '<span class="ur-mp-chip" style="padding-right:4px"><input type="text" class="ur-mp-mono" data-newvar placeholder="add variable" style="width:110px"><button type="button" class="editor-button editor-button-small" data-addvar><i class="fa fa-plus"></i></button></span>';
            html += '</div></div>';

            // Page values + groups
            var pageVars = model.vars.filter(function (v) {
                return v.scope === 'page';
            });
            var groupVars = model.vars.filter(function (v) {
                return v.scope === 'group';
            });
            if (pageVars.length) {
                html += '<div class="ur-mp-box"><div class="ur-mp-h"><span>Page values <small>— same for every instance</small></span></div>';
                html += '<div class="ur-mp-grid" style="grid-template-columns:110px minmax(0,1fr)">';
                pageVars.forEach(function (v) {
                    html +=
                        '<label class="ur-mp-mono" style="width:auto;margin:0">' +
                        esc(v.k) +
                        '</label><input type="text" class="ur-mp-mono" data-page="' +
                        esc(v.k) +
                        '" value="' +
                        esc(model.page[v.k]) +
                        '">';
                });
                html += '</div></div>';
            }
            if (groupVars.length) {
                html +=
                    '<div class="ur-mp-box"><div class="ur-mp-h"><span>Groups <small>— values that change together</small></span><button type="button" class="editor-button editor-button-small" data-addgroup><i class="fa fa-plus"></i> group</button></div>';
                var gcols = '110px ' + groupVars.map(function () { return 'minmax(0,1fr)'; }).join(' ') + ' 26px';
                html += '<div class="ur-mp-grid" style="grid-template-columns:' + gcols + '">';
                html += '<span class="ur-mp-muted">Group</span>';
                groupVars.forEach(function (v) {
                    html += '<span class="ur-mp-muted ur-mp-mono">' + esc(v.k) + '</span>';
                });
                html += '<span></span>';
                model.groups.forEach(function (g, gi) {
                    html += '<input type="text" data-gid="' + gi + '" value="' + esc(g.id) + '" aria-label="Group name">';
                    groupVars.forEach(function (v) {
                        html +=
                            '<input type="text" class="ur-mp-mono" data-gval="' +
                            gi +
                            '" data-k="' +
                            esc(v.k) +
                            '" value="' +
                            esc(g.vals[v.k]) +
                            '" aria-label="' +
                            esc((g.id || 'group') + ' ' + v.k) +
                            '">';
                    });
                    html +=
                        '<button type="button" class="editor-button editor-button-small ur-mp-icon" data-delgroup="' +
                        gi +
                        '" title="Remove group"><i class="fa fa-times"></i></button>';
                });
                html += '</div>';
                if (!model.groups.length) html += '<div class="ur-mp-muted">No groups yet.</div>';
                html += '</div>';
            }

            // Instances
            var cols = rowColumns();
            html +=
                '<div class="ur-mp-box"><div class="ur-mp-h"><span>Instances <small data-count></small></span><span style="display:flex;gap:4px;flex-wrap:wrap">' +
                '<button type="button" class="editor-button editor-button-small" data-paste><i class="fa fa-clipboard"></i> Paste from spreadsheet</button>' +
                '<button type="button" class="editor-button editor-button-small" data-import><i class="fa fa-download"></i> Import rows from page</button>' +
                '<button type="button" class="editor-button editor-button-small" data-discover><i class="fa fa-search"></i> Discover</button>' +
                '<button type="button" class="editor-button editor-button-small" data-addrow><i class="fa fa-plus"></i> row</button></span></div>';
            html += '<div data-summary></div>';
            html += '<div class="ur-mp-table">';
            html += '<div class="ur-mp-row ur-mp-head" style="grid-template-columns:' + cols.css + '"><span></span><span>Names</span>';
            cols.rowVars.forEach(function (v) {
                html += '<span class="ur-mp-mono">' + esc(v.k) + '</span>';
            });
            if (cols.hasGroups) html += '<span>Group</span>';
            if (templated()) html += '<span>Template</span>';
            html += '<span>Status</span><span></span></div>';

            var tpls = templated() ? templatePages(node.id) : [];
            model.rows.forEach(function (r, ri) {
                html += '<div data-rowwrap="' + ri + '">';
                html += '<div class="ur-mp-row" data-row="' + ri + '" style="grid-template-columns:' + cols.css + '">';
                html +=
                    '<button type="button" class="editor-button editor-button-small ur-mp-icon" data-toggle="' +
                    ri +
                    '" aria-expanded="' +
                    (state.open[ri] ? 'true' : 'false') +
                    '" title="Show instances"><i class="fa fa-caret-' +
                    (state.open[ri] ? 'down' : 'right') +
                    '"></i></button>';
                html +=
                    '<input type="text" class="ur-mp-mono" data-name="' +
                    ri +
                    '" value="' +
                    esc(r.name) +
                    '" placeholder="e.g. 1.3.1...1.3.6" aria-label="Names, row ' +
                    (ri + 1) +
                    '">';
                cols.rowVars.forEach(function (v) {
                    html +=
                        '<input type="text" class="ur-mp-mono" data-rval="' +
                        ri +
                        '" data-k="' +
                        esc(v.k) +
                        '" value="' +
                        esc(r.vals[v.k]) +
                        '" aria-label="' +
                        esc(v.k) +
                        ', row ' +
                        (ri + 1) +
                        '">';
                });
                if (cols.hasGroups) {
                    html += '<select data-rgroup="' + ri + '" aria-label="Group, row ' + (ri + 1) + '"><option value="">—</option>';
                    model.groups.forEach(function (g) {
                        html += '<option value="' + esc(g.id) + '"' + (g.id === r.group ? ' selected' : '') + '>' + esc(g.id) + '</option>';
                    });
                    if (r.group && !model.groups.some(function (g) { return g.id === r.group; })) {
                        html += '<option value="' + esc(r.group) + '" selected>' + esc(r.group) + ' (missing)</option>';
                    }
                    html += '</select>';
                }
                if (templated()) {
                    var dt = defaultTemplate();
                    html +=
                        '<select data-rtpl="' +
                        ri +
                        '" aria-label="Template, row ' +
                        (ri + 1) +
                        '"><option value="">' +
                        esc(dt ? 'Default: ' + (RED.nodes.node(dt) || {}).name : '— choose —') +
                        '</option>';
                    tpls.forEach(function (t) {
                        html += '<option value="' + esc(t.id) + '"' + (t.id === r.template ? ' selected' : '') + '>' + esc(t.label) + '</option>';
                    });
                    if (r.template && !tpls.some(function (t) { return t.id === r.template; })) {
                        html += '<option value="' + esc(r.template) + '" selected>(missing page)</option>';
                    }
                    html += '</select>';
                }
                html += '<span data-status="' + ri + '"></span>';
                html +=
                    '<button type="button" class="editor-button editor-button-small ur-mp-icon" data-delrow="' +
                    ri +
                    '" title="Remove row"><i class="fa fa-times"></i></button>';
                html += '</div><div class="ur-mp-insts" data-insts="' + ri + '" style="display:' + (state.open[ri] ? 'flex' : 'none') + '"></div></div>';
            });
            html += '</div>';
            html +=
                '<div class="ur-mp-muted">Each cell takes one value, a list (<span class="ur-mp-mono">4,8,7</span>), a range (<span class="ur-mp-mono">1.3.1...1.3.6</span> counts the last number up) or a mix (<span class="ur-mp-mono">1.3.1...1.3.6,1.3.6A,1.3.7...1.3.20</span>). A single value applies to every instance in the row. Every cell in a row must give the same count; open a row to check what lines up.</div>';
            html += '</div>';

            // Resolved + tester
            html += '<div class="ur-mp-box" data-resolved></div>';
            html +=
                '<div class="ur-mp-box"><div class="ur-mp-h"><span>Topic tester <small>— paste a topic from MQTT</small></span></div><input type="text" class="ur-mp-mono" data-test value="' +
                esc(state.testTopic) +
                '" placeholder="glp/0/…"><div data-testresult></div></div>';

            html += '</div>';
            $container.html(html);
            bind();
            updateStatus();
        }

        // ---- status (no input rebuild, so typing keeps focus)

        var statusTimer = null;
        function scheduleStatus() {
            clearTimeout(statusTimer);
            statusTimer = setTimeout(updateStatus, 150);
        }

        var lastRes = null;
        function updateStatus() {
            var res = MP.resolve(model, ctx());
            lastRes = res;
            var errs = res.issues.filter(function (i) {
                return i.level === 'error';
            });
            $container.find('[data-count]').text('(' + model.rows.length + ' rows → ' + res.instances.length + ' instances)');
            var $sum = $container.find('[data-summary]');
            if (errs.length) {
                $sum.html(
                    '<div class="ur-mp-summary bad"><b>' +
                        errs.length +
                        (errs.length === 1 ? ' problem' : ' problems') +
                        ' to fix. Rows with problems are left out until fixed.</b><ul>' +
                        errs
                            .slice(0, 12)
                            .map(function (i) {
                                return '<li>' + esc(i.msg) + '</li>';
                            })
                            .join('') +
                        (errs.length > 12 ? '<li>…and ' + (errs.length - 12) + ' more</li>' : '') +
                        '</ul></div>'
                );
            } else {
                $sum.html(
                    '<div class="ur-mp-summary ok">✓ ' +
                        res.instances.length +
                        ' instances · every variable set · no duplicates' +
                        (detected.unused.length ? ' · not used by any pattern: ' + esc(detected.unused.join(', ')) : '') +
                        '</div>'
                );
            }
            res.rows.forEach(function (row, ri) {
                var msg = row.msgs[0] || (row.dupName ? row.dupName + ' appears twice' : '') || (row.dupOf ? 'duplicate: ' + row.dupOf : '');
                var $st = $container.find('[data-status="' + ri + '"]');
                $st.html(
                    msg
                        ? '<span class="ur-mp-bad"><i class="fa fa-exclamation-circle"></i> ' + esc(msg) + '</span>'
                        : '<span class="ur-mp-ok"><i class="fa fa-check"></i> ' + row.count + (row.count === 1 ? ' instance' : ' instances') + '</span>'
                );
                $container.find('[data-row="' + ri + '"]').toggleClass('ur-mp-err', !!msg);
                var $insts = $container.find('[data-insts="' + ri + '"]');
                if (state.open[ri]) {
                    var rowVars = model.vars.filter(function (v) {
                        return v.scope === 'row';
                    });
                    $insts.html(
                        res.instances
                            .slice(row.start, row.end)
                            .map(function (it, j) {
                                var idx = row.start + j;
                                var vals = rowVars
                                    .map(function (v) {
                                        return v.k + '=' + it.params[v.k];
                                    })
                                    .join(' ');
                                return (
                                    '<button type="button" class="ur-mp-inst' +
                                    (idx === state.sel ? ' sel' : '') +
                                    '" data-pick="' +
                                    idx +
                                    '">' +
                                    esc(it.label) +
                                    (vals ? '  ' + esc(vals) : '') +
                                    '</button>'
                                );
                            })
                            .join('') || '<span class="ur-mp-muted">No instances.</span>'
                    );
                }
            });
            renderResolved(res);
            renderTester(res);
        }

        function sourceOf(k, it) {
            var v = MP.findVar(model, k);
            if (!v) return '';
            if (v.scope === 'page') return 'page';
            if (v.scope === 'group') return 'group ' + (it.group || '—');
            return 'row';
        }

        function highlight(pattern, params) {
            var lower = {};
            Object.keys(params).forEach(function (k) {
                lower[k.toLowerCase()] = params[k];
            });
            return esc(pattern).replace(/\{([^}\/]+)\}/g, function (all, name) {
                var v = lower[name.trim().toLowerCase()];
                return v === undefined || v === '' ? '<i>' + all + '</i>' : '<b>' + esc(v) + '</b>';
            });
        }

        function renderResolved(res) {
            var $r = $container.find('[data-resolved]');
            if (!res.instances.length) {
                $r.html('<div class="ur-mp-h"><span>Resolved</span></div><div class="ur-mp-muted">No instances yet.</div>');
                return;
            }
            if (state.sel >= res.instances.length) state.sel = 0;
            var it = res.instances[state.sel];
            var html =
                '<div class="ur-mp-h"><span>Resolved — ' +
                esc(it.label) +
                (templated() ? ' <small>· ' + esc(pageLabel(it.template)) + '</small>' : '') +
                '</span><small class="ur-mp-muted">Open a row and click an instance to see it here</small></div><div class="ur-mp-chips">';
            res.varNames.forEach(function (k) {
                var v = it.params[k];
                html +=
                    v === undefined || v === ''
                        ? '<span class="ur-mp-chip ur-mp-bad" style="padding-right:10px"><b class="ur-mp-mono">' + esc(k) + '</b> not set</span>'
                        : '<span class="ur-mp-chip" style="padding-right:10px"><b class="ur-mp-mono">' +
                          esc(k) +
                          '=' +
                          esc(v) +
                          '</b><span class="ur-mp-muted">from ' +
                          esc(sourceOf(k, it)) +
                          '</span></span>';
            });
            html += '</div>';
            var pats = patternsFor(it.template);
            if (pats.length) {
                html += '<div class="ur-mp-muted">Topics this instance listens to</div>';
                pats.slice(0, 8).forEach(function (p) {
                    html += '<code class="ur-mp-code">' + highlight(p, it.params) + '</code>';
                });
                if (pats.length > 8) html += '<div class="ur-mp-muted">+' + (pats.length - 8) + ' more patterns</div>';
            }
            html += '<div class="ur-mp-muted">Instance ID <span class="ur-mp-mono">' + esc(it.id) + '</span> (built the same way as before, so saved widget state carries over)</div>';
            $r.html(html);
        }

        function renderTester(res) {
            var $t = $container.find('[data-testresult]');
            var topic = state.testTopic.trim();
            if (!topic) {
                $t.html('');
                return;
            }
            var hits = [];
            var anyMatch = null;
            var pageIds = Object.keys(detected.patterns);
            pageIds.forEach(function (pid) {
                detected.patterns[pid].forEach(function (p) {
                    var caps = MP.matchTopic(p, topic);
                    if (!caps) return;
                    anyMatch = anyMatch || { pattern: p, caps: caps };
                    res.instances.forEach(function (it) {
                        if (!it.ok) return;
                        if (templated() && (it.template || defaultTemplate()) !== pid) return;
                        var lower = {};
                        Object.keys(it.params).forEach(function (k) {
                            lower[k.toLowerCase()] = String(it.params[k]);
                        });
                        var all = Object.keys(caps).every(function (k) {
                            return lower[k] === caps[k];
                        });
                        if (all && hits.indexOf(it) < 0) hits.push(it);
                    });
                });
            });
            var capsText = anyMatch
                ? Object.keys(anyMatch.caps)
                      .map(function (k) {
                          return k + '=' + anyMatch.caps[k];
                      })
                      .join('  ')
                : '';
            if (hits.length) {
                $t.html(
                    '<div class="ur-mp-summary ok"><b>Routes to ' +
                        esc(
                            hits
                                .map(function (h) {
                                    return h.label;
                                })
                                .join(', ')
                        ) +
                        '</b><div class="ur-mp-mono">' +
                        esc(capsText) +
                        '</div></div>'
                );
            } else if (anyMatch) {
                $t.html('<div class="ur-mp-summary bad" style="background:#fff6e8;color:#7a4a00;border-color:#f0d3a3"><b>Pattern matched, but no instance has these values</b><div class="ur-mp-mono">' + esc(capsText) + '</div></div>');
            } else {
                $t.html('<div class="ur-mp-summary bad"><b>Topic doesn\'t match any widget topic pattern</b></div>');
            }
        }

        // ---- events

        function bind() {
            var $c = $container;
            $c.find('[data-scope]').on('change', function () {
                var v = model.vars[+$(this).attr('data-scope')];
                MP.setScope(model, v.k, $(this).val());
                render();
            });
            $c.find('[data-delvar]').on('click', function () {
                var v = model.vars[+$(this).attr('data-delvar')];
                model.vars.splice(+$(this).attr('data-delvar'), 1);
                delete model.page[v.k];
                model.groups.forEach(function (g) {
                    delete g.vals[v.k];
                });
                model.rows.forEach(function (r) {
                    delete r.vals[v.k];
                });
                render();
            });
            var addVar = function () {
                var k = String($c.find('[data-newvar]').val() || '').trim();
                if (!k || MP.findVar(model, k)) return;
                model.vars.push({ k: k, scope: 'row' });
                render();
            };
            $c.find('[data-addvar]').on('click', addVar);
            $c.find('[data-newvar]').on('keydown', function (e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    addVar();
                }
            });
            $c.find('[data-page]').on('input', function () {
                model.page[$(this).attr('data-page')] = $(this).val();
                scheduleStatus();
            });
            $c.find('[data-addgroup]').on('click', function () {
                var vals = {};
                model.vars.forEach(function (v) {
                    if (v.scope === 'group') vals[v.k] = '';
                });
                model.groups.push({ id: 'G' + (model.groups.length + 1), vals: vals });
                render();
            });
            $c.find('[data-gid]').on('change', function () {
                var g = model.groups[+$(this).attr('data-gid')];
                var old = g.id;
                g.id = String($(this).val()).trim();
                model.rows.forEach(function (r) {
                    if (r.group === old) r.group = g.id;
                });
                render();
            });
            $c.find('[data-gval]').on('input', function () {
                model.groups[+$(this).attr('data-gval')].vals[$(this).attr('data-k')] = $(this).val();
                scheduleStatus();
            });
            $c.find('[data-delgroup]').on('click', function () {
                model.groups.splice(+$(this).attr('data-delgroup'), 1);
                render();
            });
            $c.find('[data-addrow]').on('click', function () {
                var last = model.rows[model.rows.length - 1];
                var vals = {};
                model.vars.forEach(function (v) {
                    if (v.scope === 'row') vals[v.k] = '';
                });
                model.rows.push({ name: '', group: last ? last.group : '', template: last ? last.template : '', vals: vals });
                render();
                $c.find('[data-name="' + (model.rows.length - 1) + '"]').focus();
            });
            $c.find('[data-delrow]').on('click', function () {
                var ri = +$(this).attr('data-delrow');
                model.rows.splice(ri, 1);
                state.open = {};
                render();
            });
            $c.find('[data-toggle]').on('click', function () {
                var ri = +$(this).attr('data-toggle');
                state.open[ri] = !state.open[ri];
                $(this).attr('aria-expanded', state.open[ri] ? 'true' : 'false').find('i').attr('class', 'fa fa-caret-' + (state.open[ri] ? 'down' : 'right'));
                $c.find('[data-insts="' + ri + '"]').css('display', state.open[ri] ? 'flex' : 'none');
                if (state.open[ri] && lastRes && lastRes.rows[ri]) state.sel = lastRes.rows[ri].start;
                updateStatus();
            });
            $c.find('[data-name]').on('input', function () {
                model.rows[+$(this).attr('data-name')].name = $(this).val();
                scheduleStatus();
            });
            $c.find('[data-rval]').on('input', function () {
                model.rows[+$(this).attr('data-rval')].vals[$(this).attr('data-k')] = $(this).val();
                scheduleStatus();
            });
            $c.find('[data-rgroup]').on('change', function () {
                model.rows[+$(this).attr('data-rgroup')].group = $(this).val();
                scheduleStatus();
            });
            $c.find('[data-rtpl]').on('change', function () {
                model.rows[+$(this).attr('data-rtpl')].template = $(this).val();
                render(); // template change may bring new variables
            });
            $c.find('[data-test]').on('input', function () {
                state.testTopic = $(this).val();
                scheduleStatus();
            });
            $c.find('[data-paste]').on('click', openPasteDialog);
            $c.find('[data-import]').on('click', openImportDialog);
            $c.find('[data-discover]').on('click', openDiscoverDialog);
        }

        // ---- dialogs

        function dialog(title, $body, buttons, width) {
            var $d = $('<div></div>').append($body);
            $d.dialog({
                title: title,
                modal: true,
                width: width || 640,
                maxHeight: $(window).height() - 80,
                buttons: buttons,
                close: function () {
                    $d.dialog('destroy').remove();
                },
            });
            return $d;
        }

        function columnsForPaste() {
            var cols = ['Names'];
            model.vars.forEach(function (v) {
                if (v.scope === 'row') cols.push(v.k);
            });
            if (model.vars.some(function (v) { return v.scope === 'group'; })) cols.push('Group');
            if (templated()) cols.push('Template');
            return cols;
        }

        function openPasteDialog() {
            var cols = columnsForPaste();
            var $b = $(
                '<div class="ur-mp" style="gap:8px"><div class="ur-mp-muted">One row per line, columns separated by tabs (copy cells straight from Excel or Google Sheets), in this order:</div>' +
                    '<div class="ur-mp-mono">' +
                    esc(cols.join(' → ')) +
                    '</div><textarea style="width:100%;height:220px;font-family:Menlo,Consolas,monospace;font-size:12px" placeholder="1.3.1...1.3.6\t1...6\tWS0"></textarea>' +
                    '<label style="width:auto"><input type="checkbox" data-replace style="width:auto;margin:0 6px 0 0">Replace existing rows</label>' +
                    '<div class="ur-mp-muted">A header row is skipped. Groups are matched by name; templates by page name.</div></div>'
            );
            var $d = dialog('Paste rows', $b, [
                {
                    text: 'Cancel',
                    click: function () {
                        $(this).dialog('close');
                    },
                },
                {
                    text: 'Add rows',
                    class: 'primary',
                    click: function () {
                        var text = $b.find('textarea').val() || '';
                        var lines = text.split(/\r?\n/).filter(function (l) {
                            return l.trim() !== '';
                        });
                        var tpls = templated() ? templatePages(node.id) : [];
                        var rows = [];
                        lines.forEach(function (line, li) {
                            var cells = line.indexOf('\t') >= 0 ? line.split('\t') : line.split(';');
                            cells = cells.map(function (c) {
                                return c.trim();
                            });
                            if (li === 0 && /^names?$/i.test(cells[0])) return;
                            var r = { name: cells[0] || '', group: '', template: '', vals: {} };
                            var ci = 1;
                            model.vars.forEach(function (v) {
                                if (v.scope === 'row') r.vals[v.k] = cells[ci++] || '';
                            });
                            if (cols.indexOf('Group') >= 0) r.group = cells[ci++] || '';
                            if (templated()) {
                                var t = (cells[ci++] || '').toLowerCase();
                                var hit = tpls.filter(function (p) {
                                    var n = (RED.nodes.node(p.id) || {}).name || '';
                                    return p.id.toLowerCase() === t || n.toLowerCase() === t || p.label.toLowerCase() === t;
                                })[0];
                                r.template = hit ? hit.id : '';
                            }
                            rows.push(r);
                        });
                        if ($b.find('[data-replace]').prop('checked')) model.rows = [];
                        model.rows = model.rows.filter(function (r) {
                            return r.name.trim() !== '' || Object.keys(r.vals).some(function (k) { return String(r.vals[k]).trim() !== ''; });
                        });
                        model.rows = model.rows.concat(rows);
                        state.open = {};
                        $(this).dialog('close');
                        render();
                    },
                },
            ]);
            return $d;
        }

        function openImportDialog() {
            var pages = importablePages(node.id);
            if (!pages.length) {
                RED.notify('No other Multi Page with instances to import from.', 'warning');
                return;
            }
            var $b = $(
                '<div class="ur-mp" style="gap:8px"><div class="ur-mp-muted">Copies the instances of other Multi Pages into this table. ' +
                    (templated() ? "Each page's referenced template becomes the rows' template. " : '') +
                    'Instance IDs stay the same. Delete the old pages yourself once this page works.</div><div data-list style="max-height:320px;overflow:auto;border:1px solid #eee;padding:6px"></div><div data-warn></div></div>'
            );
            $b.find('[data-list]').html(
                pages
                    .map(function (p, i) {
                        return (
                            '<label style="display:flex;gap:8px;align-items:center;width:auto;margin:2px 0"><input type="checkbox" data-pi="' +
                            i +
                            '" style="width:auto;margin:0"><span>' +
                            esc(p.label) +
                            ' <span class="ur-mp-muted">(' +
                            p.count +
                            ' instances)</span></span></label>'
                        );
                    })
                    .join('')
            );
            dialog('Import rows from pages', $b, [
                {
                    text: 'Cancel',
                    click: function () {
                        $(this).dialog('close');
                    },
                },
                {
                    text: 'Import',
                    class: 'primary',
                    click: function () {
                        var warnings = [];
                        var added = 0;
                        model.rows = model.rows.filter(function (r) {
                            return r.name.trim() !== '';
                        });
                        $b.find('[data-pi]:checked').each(function () {
                            var p = pages[+$(this).attr('data-pi')].node;
                            var tpl = p.pageType === 'inherited' ? p.refPage : p.id;
                            var list;
                            if (p.multi && p.multi.v === 2) {
                                list = MP.resolve(p.multi, { defaultTemplate: p.refPage }).instances.map(function (it) {
                                    return { name: it.name, params: it.params, template: it.template || tpl };
                                });
                            } else {
                                list = MP.flattenLegacy(p.instances).map(function (f) {
                                    return { name: f.name, params: f.params, template: tpl };
                                });
                            }
                            if (!templated()) {
                                list.forEach(function (it) {
                                    it.template = '';
                                });
                            }
                            var out = MP.appendInstances(model, list, '');
                            added += out.rows;
                            warnings = warnings.concat(out.warnings);
                        });
                        state.open = {};
                        render();
                        if (warnings.length) {
                            RED.notify('Imported ' + added + ' rows. Skipped:<br>' + warnings.slice(0, 10).map(esc).join('<br>'), 'warning');
                        }
                        $(this).dialog('close');
                    },
                },
            ]);
        }

        function discoveryIds() {
            var ids = [node.id];
            if (templated()) {
                if (defaultTemplate()) ids.push(defaultTemplate());
                model.rows.forEach(function (r) {
                    if (r.template && ids.indexOf(r.template) < 0) ids.push(r.template);
                });
            }
            return ids;
        }

        function openDiscoverDialog() {
            var $b = $('<div class="ur-mp" style="gap:8px"><div class="ur-mp-muted">Loading…</div></div>');
            var dstate = { tab: 'new', thr: 15 * 60 * 1000, filter: '', picks: {}, data: null };
            var $d = dialog('Discover instances — ' + (node.name || 'page'), $b, [
                {
                    text: 'Close',
                    click: function () {
                        $(this).dialog('close');
                    },
                },
                {
                    text: 'Add selected rows',
                    class: 'primary',
                    click: function () {
                        var added = applyPicks();
                        if (added) {
                            $(this).dialog('close');
                            render();
                        }
                    },
                },
            ], 900);

            $.getJSON('ur_page/discovery', { ids: discoveryIds().join(',') })
                .done(function (data) {
                    dstate.data = data;
                    draw();
                })
                .fail(function () {
                    $b.html('<div class="ur-mp-summary bad">Could not load discovery data. Is the flow deployed?</div>');
                });

            function analysis() {
                var res = MP.resolve(model, ctx());
                var now = dstate.data.now || Date.now();
                return { res: res, out: MP.analyzeDiscovery(res, dstate.data, { now: now, silentAfterMs: dstate.thr, muted: state.muted }), now: now };
            }

            function applyPicks() {
                var a = analysis();
                var tpls = [];
                var problems = [];
                var rows = [];
                a.out.suggestions.forEach(function (s, i) {
                    var p = dstate.picks[i];
                    if (!p || !p.on) return;
                    var names = MP.parseList(p.names || '');
                    if (names.err || names.list.length !== s.count) {
                        problems.push('Suggested row ' + (i + 1) + ': enter ' + s.count + ' names');
                        return;
                    }
                    if (templated() && !p.template && !defaultTemplate()) {
                        problems.push('Suggested row ' + (i + 1) + ': choose a template');
                        return;
                    }
                    var gid = s.group;
                    if (s.newGroup) {
                        gid = Object.keys(s.groupVals)
                            .map(function (k) {
                                return k + '=' + s.groupVals[k];
                            })
                            .join(' ');
                        if (!model.groups.some(function (g) { return g.id === gid; })) model.groups.push({ id: gid, vals: JSON.parse(JSON.stringify(s.groupVals)) });
                    }
                    rows.push({ name: p.names, group: gid, template: p.template || '', vals: JSON.parse(JSON.stringify(s.vals)) });
                });
                if (problems.length) {
                    RED.notify(problems.map(esc).join('<br>'), 'warning');
                    return 0;
                }
                if (!rows.length) {
                    RED.notify('Tick a suggested row and give it names first.', 'warning');
                    return 0;
                }
                model.rows = model.rows.filter(function (r) {
                    return r.name.trim() !== '';
                });
                model.rows = model.rows.concat(rows);
                state.open = {};
                return rows.length;
            }

            function draw() {
                var a = analysis();
                var out = a.out;
                var silentActive = out.silent.filter(function (s) {
                    return s.kind !== 'muted';
                });
                var unconfigured = out.suggestions.reduce(function (n, s) {
                    return n + s.count;
                }, 0) + out.closeMatches.length;
                var html =
                    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><span class="ur-mp-muted">From messages already reaching ' +
                    (templated() ? "this page's template widgets" : "this page's widgets") +
                    ' since ' +
                    (out.since ? 'deploy, ' + esc(agoText(a.now - out.since)) : 'deploy (nothing recorded yet)') +
                    '. Nothing new is subscribed.</span>' +
                    '<label style="width:auto;display:flex;gap:6px;align-items:center;margin:0">Silent after <select data-thr style="width:auto">' +
                    [
                        [5, '5 min'],
                        [15, '15 min'],
                        [60, '1 hour'],
                        [240, '4 hours'],
                    ]
                        .map(function (o) {
                            return '<option value="' + o[0] * 60000 + '"' + (o[0] * 60000 === dstate.thr ? ' selected' : '') + '>' + o[1] + '</option>';
                        })
                        .join('') +
                    '</select></label></div>';
                html += '<div class="ur-mp-tabs" role="tablist">';
                [
                    ['new', 'Not configured (' + unconfigured + ')'],
                    ['recv', 'Receiving (' + out.receiving.length + ')'],
                    ['silent', 'Silent (' + silentActive.length + ')'],
                ].forEach(function (t) {
                    html +=
                        '<button type="button" role="tab" class="ur-mp-tab' +
                        (dstate.tab === t[0] ? ' on' : '') +
                        '" aria-selected="' +
                        (dstate.tab === t[0]) +
                        '" data-tab="' +
                        t[0] +
                        '">' +
                        esc(t[1]) +
                        '</button>';
                });
                html += '</div><div data-body style="max-height:60vh;overflow:auto"></div>';
                $b.html(html);
                var $body = $b.find('[data-body]');

                if (dstate.tab === 'new') $body.html(drawNew(out));
                if (dstate.tab === 'recv') $body.html(drawRecv(out, a.now));
                if (dstate.tab === 'silent') $body.html(drawSilent(out, a.now));

                $b.find('[data-tab]').on('click', function () {
                    dstate.tab = $(this).attr('data-tab');
                    draw();
                });
                $b.find('[data-thr]').on('change', function () {
                    dstate.thr = +$(this).val();
                    draw();
                });
                $b.find('[data-sg-on]').on('change', function () {
                    var i = +$(this).attr('data-sg-on');
                    dstate.picks[i] = dstate.picks[i] || {};
                    dstate.picks[i].on = $(this).prop('checked');
                });
                $b.find('[data-sg-names]').on('input', function () {
                    var i = +$(this).attr('data-sg-names');
                    dstate.picks[i] = dstate.picks[i] || {};
                    dstate.picks[i].names = $(this).val();
                    if ($(this).val()) {
                        dstate.picks[i].on = true;
                        $b.find('[data-sg-on="' + i + '"]').prop('checked', true);
                    }
                    var n = MP.parseList($(this).val());
                    var need = +$(this).attr('data-need');
                    $b.find('[data-sg-status="' + i + '"]').html(
                        n.err ? '<span class="ur-mp-warn">Enter ' + need + ' names</span>' : n.list.length !== need ? '<span class="ur-mp-warn">Names has ' + n.list.length + ', ' + need + ' needed</span>' : '<span class="ur-mp-ok">✓ Ready</span>'
                    );
                });
                $b.find('[data-sg-tpl]').on('change', function () {
                    var i = +$(this).attr('data-sg-tpl');
                    dstate.picks[i] = dstate.picks[i] || {};
                    dstate.picks[i].template = $(this).val();
                });
                $b.find('[data-fix]').on('click', function () {
                    var cm = out.closeMatches[+$(this).attr('data-fix')];
                    model.rows[cm.instance.row].group = cm.fixGroup;
                    render();
                    draw();
                    RED.notify(esc(cm.instance.label) + ' moved to group ' + esc(cm.fixGroup) + '.', 'success');
                });
                $b.find('[data-mute]').on('click', function () {
                    var label = $(this).attr('data-mute');
                    state.muted[label] = !state.muted[label];
                    draw();
                });
                $b.find('[data-filter]').on('input', function () {
                    dstate.filter = $(this).val();
                    var f = dstate.filter.toLowerCase();
                    $b.find('[data-recv-row]').each(function () {
                        $(this).toggle(!f || $(this).text().toLowerCase().indexOf(f) >= 0);
                    });
                });
                if (dstate.filter) $b.find('[data-filter]').trigger('input');
                $b.find('[data-goto]').on('click', function () {
                    dstate.tab = $(this).attr('data-goto');
                    draw();
                });
            }

            function valsText(vals) {
                return Object.keys(vals)
                    .map(function (k) {
                        return k + '=' + vals[k];
                    })
                    .join(' ');
            }

            function drawNew(out) {
                var html = '';
                if (!out.suggestions.length && !out.closeMatches.length) {
                    return '<div class="ur-mp-summary ok">Every value set that matched a widget pattern belongs to an instance.</div>';
                }
                html += '<div class="ur-mp-muted" style="margin-bottom:8px">Value sets that matched a topic pattern, but no instance has them. Similar sets are grouped into suggested rows: give a row its names' + (templated() ? ' and template' : '') + ', tick it, then add.</div>';
                var tpls = templated() ? templatePages(node.id) : [];
                out.suggestions.forEach(function (s, i) {
                    var p = dstate.picks[i] || {};
                    var groupText = s.group ? 'group ' + s.group : s.newGroup ? 'new group ' + valsText(s.groupVals) : '';
                    html += '<div class="ur-mp-card"><div style="display:grid;grid-template-columns:24px minmax(0,1.3fr) minmax(0,1.6fr)' + (templated() ? ' minmax(0,1.3fr)' : '') + ' minmax(0,0.9fr);gap:10px;align-items:center">';
                    html += '<input type="checkbox" data-sg-on="' + i + '"' + (p.on ? ' checked' : '') + ' style="width:auto;margin:0" aria-label="Add suggested row ' + (i + 1) + '">';
                    html += '<div><b>' + esc(groupText || 'Suggested row') + (Object.keys(s.vals).length ? ' · ' + esc(valsText(s.vals)) : '') + '</b><div class="ur-mp-muted">' + s.count + ' value sets</div></div>';
                    html += '<div><div class="ur-mp-muted">Names (' + s.count + ' needed)</div><input type="text" class="ur-mp-mono" data-sg-names="' + i + '" data-need="' + s.count + '" value="' + esc(p.names || '') + '" placeholder="e.g. 1.3.10...1.3.14"></div>';
                    if (templated()) {
                        html += '<div><div class="ur-mp-muted">Template</div><select data-sg-tpl="' + i + '"><option value="">' + esc(defaultTemplate() ? 'Default' : '— choose —') + '</option>';
                        tpls.forEach(function (t) {
                            html += '<option value="' + esc(t.id) + '"' + (p.template === t.id ? ' selected' : '') + '>' + esc(t.label) + '</option>';
                        });
                        html += '</select></div>';
                    }
                    html += '<span data-sg-status="' + i + '" class="ur-mp-muted"></span></div>';
                    html += '<details><summary class="ur-mp-muted" style="cursor:pointer">Show value sets</summary><div class="ur-mp-mono" style="margin-top:4px">';
                    s.sets.forEach(function (set) {
                        html += esc(valsText(set.vals)) + ' · ' + set.n + ' msgs · ' + esc(agoText(Date.now() - set.last)) + '<br>';
                    });
                    html += '</div></details></div>';
                });
                out.closeMatches.forEach(function (cm, i) {
                    html +=
                        '<div class="ur-mp-card warn"><b class="ur-mp-warn">Close match: probably a wrong value, not a new instance</b><div>Messages arrive for <span class="ur-mp-mono">' +
                        esc(valsText(cm.set.vals)) +
                        '</span> (' +
                        cm.set.n +
                        ' messages). <b>' +
                        esc(cm.instance.label) +
                        '</b> is silent and differs only in ' +
                        esc(cm.diff.join(', ')) +
                        '.</div>' +
                        (cm.fixGroup
                            ? '<div><button type="button" class="editor-button" data-fix="' + i + '">Change ' + esc(cm.instance.label) + ' to group ' + esc(cm.fixGroup) + '</button></div>'
                            : '<div class="ur-mp-muted">Check the row for ' + esc(cm.instance.label) + ' (it shares a row with other instances, so no automatic fix).</div>') +
                        '</div>';
                });
                return html;
            }

            function drawRecv(out, now) {
                if (!out.receiving.length) return '<div class="ur-mp-muted">No instance has received a message within the threshold.</div>';
                var html = '<input type="search" data-filter placeholder="Filter by name or value…" value="' + esc(dstate.filter) + '" style="width:260px;margin-bottom:8px">';
                var minutes = out.since ? Math.max(1, (now - out.since) / 60000) : 1;
                html += '<div class="ur-mp-table"><div class="ur-mp-row ur-mp-head" style="grid-template-columns:minmax(0,1fr) minmax(0,1.8fr) 80px 80px 110px"><span>Instance</span><span>Values</span><span>Messages</span><span>Rate</span><span>Last seen</span></div>';
                out.receiving
                    .slice()
                    .sort(function (a, b) {
                        return a.row - b.row;
                    })
                    .forEach(function (r) {
                        html +=
                            '<div class="ur-mp-row" data-recv-row title="' +
                            esc(r.topic) +
                            '" style="grid-template-columns:minmax(0,1fr) minmax(0,1.8fr) 80px 80px 110px"><b>' +
                            esc(r.label) +
                            '</b><span class="ur-mp-mono">' +
                            esc(valsText(r.params)) +
                            '</span><span>' +
                            r.n +
                            '</span><span>' +
                            (r.n / minutes).toFixed(1) +
                            ' /min</span><span' +
                            (r.ago > dstate.thr / 2 ? ' class="ur-mp-warn"' : '') +
                            '>' +
                            esc(agoText(r.ago)) +
                            '</span></div>';
                    });
                html += '</div><div class="ur-mp-muted" style="margin-top:6px">Hover a row to see the last topic. Last seen turns amber at half the silent threshold.</div>';
                return html;
            }

            function drawSilent(out, now) {
                var groups = [
                    ['never', 'Never received since deploy'],
                    ['stopped', 'Stopped receiving'],
                    ['muted', 'Expected to be quiet (not counted)'],
                ];
                var closeByLabel = {};
                out.closeMatches.forEach(function (cm) {
                    closeByLabel[cm.instance.label] = cm;
                });
                var html = '';
                groups.forEach(function (g) {
                    var items = out.silent.filter(function (s) {
                        return s.kind === g[0];
                    });
                    if (!items.length) return;
                    html += '<h4 style="margin:6px 0">' + esc(g[1]) + ' <span class="ur-mp-muted">(' + items.length + ')</span></h4>';
                    items.forEach(function (s) {
                        var cm = closeByLabel[s.label];
                        var hint = cm
                            ? 'Close match: messages arrive with ' + valsText(cm.set.vals) + '.'
                            : s.kind === 'never'
                            ? 'Nothing since deploy and no similar messages. Offline, or only sends on change?'
                            : s.kind === 'stopped'
                            ? 'Was receiving (' + s.n + ' messages), last seen ' + agoText(s.ago) + '.'
                            : 'Marked as expected to be quiet for this session.';
                        var pats = patternsFor(s.template);
                        html +=
                            '<div class="ur-mp-card' +
                            (cm ? ' warn' : '') +
                            '"><div style="display:grid;grid-template-columns:minmax(0,0.9fr) minmax(0,1.6fr) minmax(0,2fr);gap:10px;align-items:center"><b>' +
                            esc(s.label) +
                            '</b><span class="ur-mp-mono">' +
                            esc(valsText(s.params)) +
                            '</span><span class="' +
                            (cm ? 'ur-mp-warn' : 'ur-mp-muted') +
                            '">' +
                            esc(hint) +
                            '</span></div>' +
                            (pats.length ? '<code class="ur-mp-code">' + highlight(pats[0], s.params) + '</code>' : '') +
                            '<div style="display:flex;gap:6px">' +
                            (cm ? '<button type="button" class="editor-button editor-button-small" data-goto="new">See close match</button>' : '') +
                            '<button type="button" class="editor-button editor-button-small" data-mute="' +
                            esc(s.label) +
                            '">' +
                            (s.kind === 'muted' ? 'Watch again' : 'Expected to be quiet') +
                            '</button></div></div>';
                    });
                });
                return html || '<div class="ur-mp-summary ok">✓ Every instance has received a message within the threshold.</div>';
            }

            return $d;
        }

        $container.off('.urmp').on('click.urmp', '[data-pick]', function () {
            state.sel = +$(this).attr('data-pick');
            updateStatus();
        });

        render();

        return {
            getModel: function () {
                if (opts.expressionInput) model.expression = opts.expressionInput.val();
                return MP.normalize(model);
            },
            getContext: ctx,
            refresh: render,
            resolve: function () {
                return MP.resolve(model, ctx());
            },
        };
    }

    root.URMultiPageEditor = { mount: mount };
})(typeof window !== 'undefined' ? window : this);
