/**
 * popup.js — 界面交互控制
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var items = [];
  var selectedIndex = -1;

  // ---------- Tab 切换 ----------
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
      tab.classList.add('active');
      var name = tab.getAttribute('data-tab');
      $('panel-capture').style.display = name === 'capture' ? '' : 'none';
      $('panel-config').style.display = name === 'config' ? '' : 'none';
    });
  });

  // ---------- 配置读写 ----------
  var CONFIG_KEYS = ['cfgToken', 'cfgOwner', 'cfgRepo', 'cfgBranch', 'cfgPath'];
  function loadConfig() {
    chrome.storage.sync.get(CONFIG_KEYS, function (data) {
      CONFIG_KEYS.forEach(function (k) {
        if (data[k] !== undefined) $(k).value = data[k];
      });
    });
  }
  function saveConfig() {
    var obj = {};
    CONFIG_KEYS.forEach(function (k) { obj[k] = $(k).value.trim(); });
    chrome.storage.sync.set(obj, function () {
      var s = $('cfgStatus');
      s.textContent = '✓ 配置已保存';
      s.className = 'status success';
      setTimeout(function () { s.textContent = ''; }, 2000);
    });
  }
  $('saveBtn').addEventListener('click', saveConfig);

  // ---------- 扫描 ----------
  function setStatus(msg, type) {
    var s = $('status');
    s.textContent = msg;
    s.className = 'status' + (type ? ' ' + type : '');
  }

  $('scanBtn').addEventListener('click', function () {
    setStatus('正在扫描…');
    $('results').innerHTML = '<div class="empty">扫描中…</div>';
    $('actionRow').style.display = 'none';

    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (!tabs || !tabs[0]) { setStatus('未找到活动标签页', 'error'); return; }
      var tabId = tabs[0].id;
      // 1. 页面扫描
      chrome.tabs.sendMessage(tabId, { type: 'PPT_SCAN' }, function (pageResp) {
        var pageItems = (pageResp && pageResp.ok) ? pageResp.items : [];
        // 2. 网络捕获（background）
        chrome.runtime.sendMessage({ type: 'BG_GET_CANDIDATES', tabId: tabId }, function (netResp) {
          var netItems = (netResp && netResp.ok) ? netResp.items : [];
          var all = pageItems.concat(netItems);
          // 去重
          var seen = {};
          items = all.filter(function (it) {
            var key = it.url || it.id;
            if (seen[key]) return false;
            seen[key] = true;
            return true;
          }).sort(function (a, b) { return b.confidence - a.confidence; });
          renderResults();
        });
      });
    });
  });

  function renderResults() {
    var box = $('results');
    $('count').textContent = items.length;
    if (!items.length) {
      box.innerHTML = '<div class="empty">没有发现可下载资源。<br>请先打开 PPT 并翻几页，再重新扫描。</div>';
      setStatus('扫描完成，未发现资源', 'error');
      return;
    }
    box.innerHTML = '';
    items.forEach(function (it, idx) {
      var div = document.createElement('div');
      div.className = 'item';
      var badgeClass = it.confidence >= 90 ? 'high' : (it.confidence >= 60 ? 'mid' : 'low');
      var typeTag = it.type && it.type !== 'unknown'
        ? '<span class="type-tag">' + it.type.toUpperCase() + '</span>' : '';
      var urlText = it.url || '（无直链，需手动处理）';
      div.innerHTML =
        '<input type="radio" class="radio" name="res" ' + (idx === selectedIndex ? 'checked' : '') + '>' +
        '<div class="item-body">' +
          '<div class="item-label"><span class="badge ' + badgeClass + '">' + it.label + '</span>' + typeTag + '</div>' +
          '<div class="item-url">' + escapeHtml(urlText) + '</div>' +
          '<div class="item-reason">' + escapeHtml(it.reason || '') + '</div>' +
        '</div>';
      div.addEventListener('click', function () {
        selectedIndex = idx;
        box.querySelectorAll('.item').forEach(function (n) { n.classList.remove('selected'); });
        div.classList.add('selected');
        div.querySelector('.radio').checked = true;
        $('actionRow').style.display = 'flex';
      });
      box.appendChild(div);
    });
    setStatus('扫描完成，共 ' + items.length + ' 个候选', 'success');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------- 下载 / 上传 ----------
  function showProgress(msg) {
    var p = $('progress');
    p.style.display = 'block';
    p.textContent = msg;
  }
  function hideProgress() { $('progress').style.display = 'none'; }

  function fetchFromPage(url, cb) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      chrome.tabs.sendMessage(tabs[0].id, { type: 'PPT_FETCH', url: url }, cb);
    });
  }

  function triggerDownload(base64, name, ct) {
    // 推断 mime
    var mime = ct && ct.indexOf('/') > 0 ? ct.split(';')[0] :
      (/\.pdf$/i.test(name) ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
    var bin = atob(base64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    var blob = new Blob([bytes], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  $('downloadBtn').addEventListener('click', function () {
    if (selectedIndex < 0 || !items[selectedIndex]) return;
    var it = items[selectedIndex];
    setStatus('正在下载…');
    showProgress('正在从页面抓取文件（可能需要几秒）…');
    fetchFromPage(it.url, function (resp) {
      if (chrome.runtime.lastError) {
        hideProgress(); setStatus('通信失败：' + chrome.runtime.lastError.message, 'error'); return;
      }
      if (!resp || !resp.ok) {
        hideProgress(); setStatus('下载失败：' + (resp && resp.error ? resp.error : '未知错误'), 'error'); return;
      }
      triggerDownload(resp.base64, resp.name, resp.ct);
      hideProgress();
      setStatus('✓ 已下载 ' + resp.name, 'success');
    });
  });

  $('uploadBtn').addEventListener('click', function () {
    if (selectedIndex < 0 || !items[selectedIndex]) return;
    var it = items[selectedIndex];
    chrome.storage.sync.get(CONFIG_KEYS, function (cfg) {
      if (!cfg.cfgToken || !cfg.cfgOwner || !cfg.cfgRepo) {
        setStatus('请先到「配置」页填写 Token、用户名和仓库名', 'error');
        document.querySelector('.tab[data-tab="config"]').click();
        return;
      }
      setStatus('正在下载…');
      showProgress('步骤 1/2：正在从页面抓取文件…');
      fetchFromPage(it.url, function (resp) {
        if (!resp || !resp.ok) {
          hideProgress(); setStatus('下载失败：' + (resp && resp.error ? resp.error : '未知错误'), 'error'); return;
        }
        showProgress('步骤 2/2：正在上传到 GitHub…');
        var prefix = (cfg.cfgPath || '').replace(/\/$/, '');
        var path = (prefix ? prefix + '/' : '') + resp.name;
        chrome.runtime.sendMessage({
          type: 'BG_GITHUB_UPLOAD',
          base64: resp.base64,
          config: {
            token: cfg.cfgToken,
            owner: cfg.cfgOwner,
            repo: cfg.cfgRepo,
            branch: cfg.cfgBranch || 'main',
            path: path,
            message: 'Upload ' + resp.name + ' via PPT Collector'
          }
        }, function (upResp) {
          if (chrome.runtime.lastError) {
            hideProgress(); setStatus('上传通信失败：' + chrome.runtime.lastError.message, 'error'); return;
          }
          hideProgress();
          if (!upResp || !upResp.ok) {
            setStatus('上传失败：' + (upResp && upResp.error ? upResp.error : '未知错误'), 'error');
            return;
          }
          var htmlUrl = upResp.data && upResp.data.content && upResp.data.content.html_url;
          setStatus('✓ 上传成功：' + resp.name, 'success');
          if (htmlUrl) {
            var p = $('progress');
            p.style.display = 'block';
            p.innerHTML = '文件地址：<a href="' + escapeHtml(htmlUrl) + '" target="_blank">' + escapeHtml(htmlUrl) + '</a>';
          }
        });
      });
    });
  });

  loadConfig();
})();
