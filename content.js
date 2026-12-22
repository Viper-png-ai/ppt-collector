/**
 * content.js — 注入页面的脚本
 * 职责：1) 扫描页面资源  2) 在页面上下文 fetch 下载（带登录态 cookie）
 */
(function () {
  'use strict';

  // 缓存 background 通过 webRequest 捕获的候选（由 background 注入消息）
  var networkCandidates = [];

  function scan() {
    var perf = window.PPTDetector ? window.PPTDetector.fromPerformance() : [];
    var dom = window.PPTDetector ? window.PPTDetector.fromDOM(document) : [];
    var all = window.PPTDetector ? window.PPTDetector.merge(perf.concat(dom).concat(networkCandidates)) : [];
    return all;
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (msg.type === 'PPT_SCAN') {
      sendResponse({ ok: true, items: scan() });
      return true;
    }

    if (msg.type === 'PPT_ADD_CANDIDATES') {
      if (msg.items && msg.items.length) {
        networkCandidates = networkCandidates.concat(msg.items);
        networkCandidates = window.PPTDetector
          ? window.PPTDetector.merge(networkCandidates)
          : networkCandidates;
      }
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === 'PPT_FETCH') {
      // 在页面上下文用 GET + 登录态抓取文件，绕过跨域与签名方法问题
      var url = msg.url;
      fetch(url, { method: 'GET', credentials: 'include', redirect: 'follow' })
        .then(function (resp) {
          if (!resp.ok) throw new Error('HTTP ' + resp.status + ' ' + resp.statusText);
          var ct = resp.headers.get('content-type') || '';
          var cd = resp.headers.get('content-disposition') || '';
          var nm = /filename\*?=(?:UTF-8'')?["']?([^;"']+)/i.exec(cd);
          var name = nm ? decodeURIComponent(nm[1]) : guessName(url, ct);
          return resp.arrayBuffer().then(function (buf) {
            return { buf: buf, name: name, ct: ct };
          });
        })
        .then(function (data) {
          var base64 = arrayBufferToBase64(data.buf);
          sendResponse({ ok: true, base64: base64, name: data.name, ct: data.ct });
        })
        .catch(function (err) {
          sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
        });
      return true;
    }
  });

  function guessName(url, ct) {
    try {
      var u = new URL(url, location.href);
      var m = u.pathname.match(/([^/]+\.(pptx?|ppsx?|pdf|pptm|ppsm))/i);
      if (m) return decodeURIComponent(m[1]);
    } catch (e) {}
    var ext = /pdf/i.test(ct) ? 'pdf' : 'pptx';
    return 'download-' + Date.now() + '.' + ext;
  }

  function arrayBufferToBase64(buffer) {
    var bytes = new Uint8Array(buffer);
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
})();
