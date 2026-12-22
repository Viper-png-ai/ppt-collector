/**
 * background.js — Service Worker
 * 职责：1) 用 webRequest 被动捕获网络中的文件候选（含 iframe）
 *       2) 执行 GitHub API 上传（有 api.github.com 跨域权限）
 */
(function () {
  'use strict';

  // importScripts 复用检测规则
  try { importScripts('detector.js'); } catch (e) {}

  // 每个 tab 缓存捕获到的候选
  var capturedByTab = {};

  chrome.webRequest.onResponseReceived.addListener(
    function (details) {
      if (!self.PPTDetector) return;
      var r = self.PPTDetector.classify(details.url);
      if (!r) return;
      // 只关心有一定置信度的资源，排除脚本样式
      if (r.confidence < 60) return;
      var tab = details.tabId;
      if (tab < 0) return;
      if (!capturedByTab[tab]) capturedByTab[tab] = [];
      capturedByTab[tab].push(r);
      if (capturedByTab[tab].length > 200) capturedByTab[tab].shift();
    },
    { urls: ['<all_urls>'] }
  );

  // tab 关闭时清理
  if (chrome.tabs && chrome.tabs.onRemoved) {
    chrome.tabs.onRemoved.addListener(function (tabId) {
      delete capturedByTab[tabId];
    });
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (msg.type === 'BG_GET_CANDIDATES') {
      // sender.tab.id 是消息来源 tab
      var tabId = sender.tab ? sender.tab.id : msg.tabId;
      sendResponse({ ok: true, items: capturedByTab[tabId] || [] });
      return true;
    }

    if (msg.type === 'BG_GITHUB_UPLOAD') {
      var cfg = msg.config;
      var path = cfg.path.replace(/^\/+/, '');
      var apiUrl = 'https://api.github.com/repos/' + encodeURIComponent(cfg.owner) + '/' +
                   encodeURIComponent(cfg.repo) + '/contents/' + path;

      var headers = {
        'Accept': 'application/vnd.github.v3+json',
        'Authorization': 'Bearer ' + cfg.token,
        'Content-Type': 'application/json',
        'User-Agent': 'PPT-Collector-Extension'
      };

      // 先查是否已存在（拿到 sha 以便更新）
      fetch(apiUrl, { method: 'GET', headers: headers })
        .then(function (resp) {
          var sha = null;
          if (resp.ok) {
            return resp.json().then(function (d) { sha = d.sha; return sha; });
          }
          return null;
        })
        .then(function (sha) {
          var body = {
            message: cfg.message || ('Upload ' + path),
            content: msg.base64,
            branch: cfg.branch || undefined
          };
          if (sha) body.sha = sha;
          return fetch(apiUrl, {
            method: 'PUT',
            headers: headers,
            body: JSON.stringify(body)
          });
        })
        .then(function (resp) {
          return resp.text().then(function (text) {
            var data;
            try { data = JSON.parse(text); } catch (e) { data = text; }
            if (!resp.ok) {
              var errMsg = (data && data.message) ? data.message : JSON.stringify(data);
              throw new Error('GitHub ' + resp.status + ': ' + errMsg);
            }
            sendResponse({ ok: true, data: data });
          });
        })
        .catch(function (err) {
          sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
        });
      return true;
    }
  });
})();
