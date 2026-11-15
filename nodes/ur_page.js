var path = require('path');

module.exports = function (RED) {
    var ui = require('../ui')(RED);

    function PageNode(config) {
        RED.nodes.createNode(this, config);
        this.config = {
            pathName: config.name.replace(/ /g, '').toLowerCase(),
            // pathName: encodeURIComponent(config.name.replace(/ /g, '').toLowerCase()),
            name: config.name,
            disp: config.disp,
            width: config.width,
            order: config.order || 0,
            folder: config.folder,
            collapse: config.collapse || false,
            // icon: config.icon || 'ti-folder',
            disabled: config.disabled || false,
            hidden: config.hidden || false,
            isMulti: config.isMulti || false,
            isSingle: typeof config.isSingle === 'boolean' ? config.isSingle : true,
            pageType: config.pageType || 'single',
            refPage: config.refPage || 'none',
            inheritInst: config.inheritInst || false,
            expression: config.expression || '',
            instances: this.instances || config.instances || [],
            // instance table (v2); `expression` and `instances` above are derived from it by the editor
            multi: config.multi || null,
            access: config.access || '',
            accessBehavior: config.accessBehavior || 'disable',
        };

        // discovery counts start again with each deploy of this page
        ui.resetMultiDiscovery(this.id);

        this.on('close', ui.addInheritedPage(RED, this));

        if (!this.config.hasOwnProperty('disp')) {
            this.config.disp = true;
        }
        if (this.config.disp !== false) {
            this.config.disp = true;
        }
        if (!this.config.hasOwnProperty('collapse')) {
            this.config.collapse = false;
        }
    }

    RED.nodes.registerType('ur_page', PageNode);

    // Editor scripts for the Multi Page instance table
    var editorLibs = ['ur_multipage.js', 'ur_multipage_editor.js'];
    RED.httpAdmin.get('/ur_page/lib/:file', function (req, res) {
        if (editorLibs.indexOf(req.params.file) < 0) {
            return res.sendStatus(404);
        }
        res.sendFile(path.join(__dirname, 'lib', req.params.file));
    });

    // Multi Page discovery: value sets seen by topic routing since deploy.
    // ?ids=<page id>,<template page id>,...
    var needsRead = RED.auth && RED.auth.needsPermission ? RED.auth.needsPermission('ur_page.read') : function (req, res, next) {
        next();
    };
    RED.httpAdmin.get('/ur_page/discovery', needsRead, function (req, res) {
        var ids = String(req.query.ids || '')
            .split(',')
            .map(function (s) {
                return s.trim();
            })
            .filter(function (s) {
                return s;
            });
        res.json(ui.getMultiDiscovery(ids));
    });
};
