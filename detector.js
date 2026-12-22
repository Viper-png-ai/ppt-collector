/**
 * detector.js — 通用 PPT/PDF 资源检测引擎
 * 设计原则：从具体到通用，逐层匹配。
 * 可在 content script 与 background service worker 中复用。
 */
(function (global) {
  'use strict';

  // 文件扩展名：覆盖 ppt/pptx/pps/ppsx/pdf 及带查询参数的动态地址
  var FILE_RE = /\.(pptx?|ppsx?|pdf|pptm|ppsm)([?#]|$)/i;

  // 对象存储 / CDN 域名特征
  var STORAGE_RE = /(cos\.|myqcloud|oss[-.]|aliyuncs|\.obs\.|s3[.-]|amazonaws|qiniu|qbox|ucloud|baidubce|cdn\.|upload)/i;
  // 签名参数特征
  var SIGN_RE = /[?&](sign|signature|token|expires|x-cos|q-sign|auth|key-time)/i;

  /**
   * 检测规则表：从最具体到最通用排列。
   * 每条规则返回 { id, label, confidence, kind, reason }
   */
  var RULES = [
    {
      id: 'signed-file',
      label: '签名直链（对象存储）',
      confidence: 100,
      detect: function (url) {
        return FILE_RE.test(url) && STORAGE_RE.test(url) && SIGN_RE.test(url);
      },
      reason: '带签名的文件直链，通常可直接 GET 下载（注意签名方法）'
    },
    {
      id: 'direct-file',
      label: '直接文件链接',
      confidence: 90,
      detect: function (url) {
        return FILE_RE.test(url);
      },
      reason: 'URL 含文件扩展名，可直接下载'
    },
    {
      id: 'download-api',
      label: '下载接口',
      confidence: 80,
      detect: function (url) {
        return /(download|downfile|export|getfile|file\/|attachment)/i.test(url) &&
               !/\.(js|css|png|jpg|svg|woff2?)($|[?#])/i.test(url);
      },
      reason: '下载类接口。HEAD 可能触发签名校验失败，优先用 GET'
    },
    {
      id: 'wps-preview',
      label: 'WPS / Office 在线预览',
      confidence: 70,
      detect: function (url) {
        return /(weboffice|wps\.|office\/p\/|onlyoffice|kindeditor|doc\!?preview|filepreview|preview\/office)/i.test(url);
      },
      reason: 'WPS/Office 预览页，内部多为分片或转码资源，通常需从同页找 download 接口'
    },
    {
      id: 'blob-data',
      label: 'Blob / Data URL',
      confidence: 60,
      detect: function (url) {
        return /^(blob:|data:)/i.test(url);
      },
      reason: '浏览器内存资源，需在页面上下文用 fetch 抓取'
    }
  ];

  function fileType(url) {
    var m = url.match(FILE_RE);
    if (!m) return 'unknown';
    var ext = m[1].toLowerCase();
    if (ext.indexOf('pdf') === 0) return 'pdf';
    if (ext.indexOf('ppt') === 0 || ext.indexOf('pps') === 0) return 'ppt';
    return 'unknown';
  }

  // 对单个 URL 分类
  function classify(url) {
    if (!url) return null;
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i].detect(url)) {
        return {
          url: url,
          id: RULES[i].id,
          label: RULES[i].label,
          confidence: RULES[i].confidence,
          reason: RULES[i].reason,
          type: fileType(url)
        };
      }
    }
    return null;
  }

  // 从 performance API 收集已加载资源
  function fromPerformance() {
    var out = [];
    try {
      var entries = (global.performance && performance.getEntriesByType('resource')) || [];
      for (var i = 0; i < entries.length; i++) {
        var r = classify(entries[i].name);
        if (r) out.push(r);
      }
    } catch (e) {}
    return out;
  }

  // 从 DOM 收集：a[href]、iframe[src]、embed、object、video source
  function fromDOM(doc) {
    var out = [];
    if (!doc) return out;
    var sels = ['a[href]', 'iframe[src]', 'embed[src]', 'object[data]', 'source[src]'];
    sels.forEach(function (sel) {
      var nodes = doc.querySelectorAll(sel);
      for (var i = 0; i < nodes.length; i++) {
        var raw = nodes[i].getAttribute('href') || nodes[i].getAttribute('src') || nodes[i].getAttribute('data');
        if (!raw) continue;
        var abs = raw;
        try { abs = new URL(raw, doc.baseURI).href; } catch (e) {}
        var r = classify(abs);
        if (r) out.push(r);
      }
    });
    // 检测 canvas（WPS 渲染场景）
    var canvases = doc.querySelectorAll('canvas');
    if (canvases.length) {
      out.push({
        url: '', id: 'canvas', label: 'Canvas 渲染画布 (' + canvases.length + '个)',
        confidence: 5, reason: '内容由 canvas 绘制，无法直接取文件；建议用「打印→另存为 PDF」',
        type: 'canvas'
      });
    }
    return out;
  }

  // 合并去重（按 URL），保留最高置信度，按置信度降序
  function merge(list) {
    var map = {};
    list.forEach(function (item) {
      var key = item.url || item.id;
      if (!map[key] || item.confidence > map[key].confidence) map[key] = item;
    });
    return Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.confidence - a.confidence; });
  }

  global.PPTDetector = {
    RULES: RULES,
    FILE_RE: FILE_RE,
    classify: classify,
    fromPerformance: fromPerformance,
    fromDOM: fromDOM,
    merge: merge,
    fileType: fileType
  };
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
