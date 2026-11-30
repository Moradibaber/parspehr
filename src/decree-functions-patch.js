/* ========== شیت حکم ========== */
function ensureDecreeHeaders() {
  if (!data.decreeHeaders) data.decreeHeaders = [];
  if (!data.decreeValues) data.decreeValues = {};
  return data.decreeHeaders;
}

/** نرمال‌سازی نام برای تطبیق هدر با آیتم کارت (ی/ک، فاصله، نیم‌فاصله) */
function normDecreeName(s) {
  return String(s == null ? '' : s)
    .replace(/[\u200c\u200d\u200e\u200f\u00a0]/g, '')
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

function findDecreeHeaderByName(name) {
  const n = normDecreeName(name);
  if (!n) return null;
  return (data.decreeHeaders || []).find(function(h) {
    return normDecreeName(h.name || h.id) === n;
  }) || null;
}

/** فهرست همه نام‌های قابل انتقال از مزایا + سفارشی کارکنان + حقوق پایه */
function collectDecreeSourceItems() {
  const items = [];
  const seen = {};
  function add(name, source) {
    const n = String(name || '').trim();
    if (!n || seen[n]) return;
    if (n.indexOf('آیتم جدید') === 0) return;
    if (typeof isDeductionOrArrearsItem === 'function' && isDeductionOrArrearsItem({ name: n })) return;
    seen[n] = true;
    items.push({ name: n, source: source || '' });
  }
  add('حقوق پایه', 'حقوق پایه');
  (data.allowances || []).forEach(function(a) {
    if (a && a.name) add(a.name, 'مزایا');
  });
  (data.employees || []).forEach(function(emp) {
    (emp.customItems || []).forEach(function(ci) {
      if (ci && ci.name) add(ci.name, 'سفارشی کارکنان');
    });
  });
  return items;
}

let _decreeSyncMode = 'transfer'; // 'transfer' | 'headers'

function openDecreeSyncPicker(mode) {
  if (!requireRole(['admin','operator'], 'ابتدا وارد شوید.')) return;
  _decreeSyncMode = mode || 'transfer';
  const title = document.getElementById('decreeSyncTitle');
  if (title) {
    title.textContent = mode === 'headers'
      ? 'انتخاب هدرها برای همگام‌سازی نام'
      : 'انتخاب آیتم‌ها برای انتقال مبلغ';
  }
  const list = collectDecreeSourceItems();
  const box = document.getElementById('decreeSyncList');
  if (!list.length) {
    box.innerHTML = '<div class="empty">آیتمی برای انتقال یافت نشد.</div>';
  } else {
    box.innerHTML = list.map(function(it, i) {
      return '<label class="check-label" style="display:flex;align-items:center;gap:8px;padding:7px 4px;border-bottom:1px solid #e2e8f0;cursor:pointer;">' +
        '<input type="checkbox" class="decree-sync-cb" value="' + it.name.replace(/"/g, '&quot;') + '" data-idx="' + i + '">' +
        '<span style="flex:1;font-size:0.88rem;">' + it.name + '</span>' +
        '<span style="font-size:0.72rem;color:#64748b;">' + it.source + '</span></label>';
    }).join('');
  }
  document.getElementById('decreeSyncModal').style.display = 'flex';
}
function closeDecreeSyncPicker() {
  document.getElementById('decreeSyncModal').style.display = 'none';
}
function decreeSyncSelectAll(on) {
  document.querySelectorAll('.decree-sync-cb').forEach(function(cb) { cb.checked = !!on; });
}
function getDecreeSyncSelectedNames() {
  const names = [];
  document.querySelectorAll('.decree-sync-cb:checked').forEach(function(cb) {
    if (cb.value) names.push(cb.value);
  });
  return names;
}
async function confirmDecreeSync() {
  const selected = getDecreeSyncSelectedNames();
  if (!selected.length) {
    alert('حداقل یک آیتم را تیک بزنید.');
    return;
  }
  if (_decreeSyncMode === 'headers') {
    applyDecreeHeadersSelected(selected);
  } else {
    await applyDecreeTransferSelected(selected);
  }
  closeDecreeSyncPicker();
}

function applyDecreeHeadersSelected(names) {
  ensureDecreeHeaders();
  let added = 0;
  names.forEach(function(n) {
    if (!findDecreeHeaderByName(n)) {
      data.decreeHeaders.push({
        id: 'h_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        name: n,
        subjectDecree: true,
        subjectEid: true,
        contractTypes: [] // خالی = همه قراردادها
      });
      added++;
    }
  });
  renderDecreeHeaders();
  renderDecreeTable();
  saveToCache();
  alert(added ? (added + ' هدر جدید اضافه شد.') : 'هدرهای انتخاب‌شده از قبل وجود داشتند.');
}

async function applyDecreeTransferSelected(selectedNames) {
  ensureDecreeHeaders();
  const ensureHeader = function(name) {
    let h = findDecreeHeaderByName(name);
    if (!h) {
      h = {
        id: 'h_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        name: name,
        subjectDecree: true,
        subjectEid: true,
        contractTypes: []
      };
      data.decreeHeaders.push(h);
    }
    return h;
  };
  const year = Number(document.getElementById('decreeYear') && document.getElementById('decreeYear').value) || data.settings.currentYear || 1405;
  let filled = 0;

  getActiveEmployees().forEach(function(emp) {
    if (!data.decreeValues[emp.code]) data.decreeValues[emp.code] = {};
  });
  try { if (typeof syncAllCardItemsToDecree === 'function') syncAllCardItemsToDecree(); } catch (eD) {}
  const out = await callCalcServer('decreeAmounts', {
    year: year, selectedNames: selectedNames, employees: getActiveEmployees(), allowances: data.allowances || []
  });
  if (!out) return;
  (out.entries || []).forEach(function(en) {
    const h = ensureHeader(en.name);
    if (!data.decreeValues[en.code]) data.decreeValues[en.code] = {};
    data.decreeValues[en.code][h.id] = en.amount;
    filled++;
  });
  // پر کردن از کارت برای آیتم‌هایی که سرور مقدار نداد (مثلاً فقط روی کارت سفارشی)
  try { syncAllCardItemsToDecree(true); } catch (e2) {}

  renderDecreeHeaders();
  renderDecreeTable();
  addChangeLog('حکم', String(year), 'انتقال انتخابی ' + selectedNames.length + ' آیتم از کارکنان/مزایا');
  saveToCache();
  alert('انتقال انجام شد. ' + filled + ' مقدار از سرور + همگام‌سازی کارت.');
}

function addDecreeHeader() {
  if (!requireRole(['admin','operator'], 'ابتدا وارد شوید.')) return;
  const name = prompt('نام هدر جدید (مثلاً حق مسئولیت، فوق‌العاده شغل، حق موتور، ایاب ذهاب...):');
  if (!name || !name.trim()) return;
  var ctFilter = (typeof getDecreeHeaderCtFilterValue === 'function') ? getDecreeHeaderCtFilterValue() : '';
  ensureDecreeHeaders().push({
    id: 'h_' + Date.now() + '_' + Math.random().toString(36).slice(2,5),
    name: name.trim(),
    subjectDecree: true,
    subjectEid: true,
    // اگر نوع قرارداد در فیلتر انتخاب شده، هدر فقط برای همان نوع
    contractTypes: ctFilter ? [ctFilter] : []
  });
  renderDecreeHeaders();
  renderDecreeTable();
  saveToCache();
}
function removeDecreeHeader(id) {
  if (!confirm('این هدر حذف شود؟ مبالغ مربوط هم پاک می‌شود.')) return;
  data.decreeHeaders = (data.decreeHeaders || []).filter(function(h) { return h.id !== id; });
  Object.keys(data.decreeValues || {}).forEach(function(code) {
    if (data.decreeValues[code]) delete data.decreeValues[code][id];
  });
  renderDecreeHeaders();
  renderDecreeTable();
  saveToCache();
}

/** آیا این هدر برای این نوع قرارداد فعال است؟ (خالی = همه) */
function headerAppliesToContract(h, contractType) {
  if (!h) return false;
  var cts = h.contractTypes;
  if (!cts || !Array.isArray(cts) || !cts.length) return true;
  var ct = String(contractType || 'normal').trim() || 'normal';
  return cts.indexOf(ct) >= 0;
}

/** هدرهای قابل‌نمایش با توجه به فیلتر قرارداد شیت */
function getVisibleDecreeHeaders() {
  var headers = ensureDecreeHeaders();
  var st = null;
  try { st = getSheetFilterState('decree'); } catch (e) {}
  var selectedCts = (st && st.contractTypes && st.contractTypes.length) ? st.contractTypes : null;
  if (!selectedCts) return headers.slice();
  // اگر همه انواع قرارداد تیک خورده‌اند → همه هدرها
  var allCts = [];
  try {
    document.querySelectorAll('.decree-ct-filter').forEach(function(cb) { allCts.push(cb.value); });
  } catch (e2) {}
  if (allCts.length && selectedCts.length >= allCts.length) return headers.slice();
  return headers.filter(function(h) {
    if (!h.contractTypes || !h.contractTypes.length) return true;
    return h.contractTypes.some(function(ct) { return selectedCts.indexOf(ct) >= 0; });
  });
}

function getDecreeHeadersForEmp(emp) {
  var headers = ensureDecreeHeaders();
  var ct = (emp && emp.contractType) || 'normal';
  return headers.filter(function(h) { return headerAppliesToContract(h, ct); });
}

function getKnownCtOptionsForDecree() {
  var ctOptions = [];
  try {
    if (typeof getKnownContractTypes === 'function') ctOptions = getKnownContractTypes();
    else if (data.settings && data.settings.contractTypesList) {
      ctOptions = (data.settings.contractTypesList || []).map(function(x) {
        return typeof x === 'string' ? { id: x, name: x } : { id: x.id || x.name, name: x.name || x.id };
      });
    }
  } catch (e) {}
  if (!ctOptions.length) {
    ctOptions = [
      { id: 'normal', name: 'عادی' },
      { id: 'daily', name: 'روزمزد' },
      { id: 'hourly', name: 'ساعتی' }
    ];
  }
  return ctOptions;
}

function getDecreeHeaderCtFilterValue() {
  var el = document.getElementById('decreeHeaderCtFilter');
  return el ? String(el.value || '').trim() : '';
}

function ensureDecreeHeaderCtFilterUi() {
  var box = document.getElementById('decreeHeadersList');
  if (!box) return;
  var wrap = document.getElementById('decreeHeaderCtFilterWrap');
  if (wrap) return;
  var parent = box.parentElement;
  if (!parent) return;
  wrap = document.createElement('div');
  wrap.id = 'decreeHeaderCtFilterWrap';
  wrap.style.cssText = 'margin-bottom:10px;';
  wrap.innerHTML =
    '<label style="font-size:0.75rem;font-weight:600;color:#0f766e;display:block;margin-bottom:4px;">نوع قرارداد برای مدیریت هدرها</label>' +
    '<select id="decreeHeaderCtFilter" onchange="onDecreeHeaderCtFilterChange()" style="width:100%;padding:6px 8px;border:1px solid #99f6e4;border-radius:7px;font-family:inherit;font-size:0.82rem;"></select>' +
    '<p style="font-size:0.68rem;color:#64748b;margin-top:4px;line-height:1.4;">ابتدا نوع قرارداد را انتخاب کنید؛ فقط هدرهای مربوط به همان نوع نمایش داده می‌شوند. با ذخیره حکم، شیت هر کارمند بر اساس نوع قرارداد خودش فیلتر می‌شود.</p>';
  parent.insertBefore(wrap, box);
  fillDecreeHeaderCtFilterOptions();
}

function fillDecreeHeaderCtFilterOptions() {
  var sel = document.getElementById('decreeHeaderCtFilter');
  if (!sel) return;
  var cur = sel.value;
  var opts = getKnownCtOptionsForDecree();
  var html = '<option value="">— همه انواع —</option>';
  opts.forEach(function(o) {
    var id = o.id || o;
    var lab = (typeof contractTypeLabel === 'function') ? contractTypeLabel(id) : (o.name || id);
    html += '<option value="' + String(id).replace(/"/g, '&quot;') + '">' + lab + '</option>';
  });
  sel.innerHTML = html;
  if (cur) sel.value = cur;
}

function onDecreeHeaderCtFilterChange() {
  renderDecreeHeaders();
  try { renderDecreeTable(); } catch (e) {}
}

function renderDecreeHeaders() {
  ensureDecreeHeaderCtFilterUi();
  fillDecreeHeaderCtFilterOptions();
  const box = document.getElementById('decreeHeadersList');
  if (!box) return;
  const listAll = ensureDecreeHeaders();
  var ctFilter = getDecreeHeaderCtFilterValue();
  var ctOptions = getKnownCtOptionsForDecree();
  var list = listAll;
  if (ctFilter) {
    list = listAll.filter(function(h) {
      return headerAppliesToContract(h, ctFilter);
    });
  }
  if (!listAll.length) {
    box.innerHTML = '<div class="empty" style="padding:12px;">هنوز هدری تعریف نشده. نوع قرارداد را انتخاب کنید و «ایجاد هدر جدید» بزنید.</div>';
    return;
  }
  if (!list.length) {
    box.innerHTML = '<div class="empty" style="padding:12px;">برای این نوع قرارداد هدری تعریف نشده. با «ایجاد هدر جدید» یک هدر مخصوص همین نوع بسازید یا از حالت «همه انواع» هدر موجود را به این نوع اضافه کنید.</div>';
    return;
  }
  var modeHint = ctFilter
    ? ('<div style="font-size:0.72rem;color:#0f766e;background:#ecfdf5;border:1px solid #99f6e4;border-radius:6px;padding:6px 8px;margin-bottom:8px;">در حال مدیریت هدرهای نوع: <b>' +
      ((typeof contractTypeLabel === 'function') ? contractTypeLabel(ctFilter) : ctFilter) +
      '</b> — تیک «فعال برای این نوع» را برای هر هدر تنظیم کنید.</div>')
    : '<div style="font-size:0.72rem;color:#64748b;margin-bottom:8px;">حالت همه انواع: قراردادهای مشمول هر هدر را با چک‌باکس مشخص کنید. برای کار ساده‌تر، یک نوع قرارداد از لیست بالا انتخاب کنید.</div>';

  box.innerHTML = modeHint + list.map(function(h) {
    var cts = Array.isArray(h.contractTypes) ? h.contractTypes : [];
    var body = '';
    if (ctFilter) {
      // حالت ساده: فقط فعال/غیرفعال برای نوع انتخاب‌شده
      var onForCt = !cts.length || cts.indexOf(ctFilter) >= 0;
      body =
        '<label class="check-label" style="font-weight:600;"><input type="checkbox" ' + (onForCt ? 'checked' : '') +
        ' onchange="toggleDecreeHeaderContract(\'' + h.id + '\',\'' + String(ctFilter).replace(/'/g, '') + '\',this.checked)"> فعال برای این نوع قرارداد</label>';
    } else {
      var ctChecks = ctOptions.map(function(opt) {
        var id = opt.id || opt;
        var lab = opt.name || opt.id || opt;
        var checked = !cts.length || cts.indexOf(id) >= 0;
        return '<label class="check-label" style="font-size:0.68rem;margin-left:6px;">' +
          '<input type="checkbox" ' + (checked ? 'checked' : '') +
          ' onchange="toggleDecreeHeaderContract(\'' + h.id + '\',\'' + String(id).replace(/'/g, '') + '\',this.checked)">' +
          (typeof contractTypeLabel === 'function' ? contractTypeLabel(id) : lab) + '</label>';
      }).join('');
      body =
        '<div style="font-size:0.7rem;color:#0f766e;font-weight:600;margin-bottom:4px;">قراردادهای مشمول این هدر (خالی/همه = همه انواع):</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:4px;">' + ctChecks + '</div>';
    }
    return '<div style="border:1px solid #ccfbf1;border-radius:8px;padding:8px;margin-bottom:6px;background:#f0fdfa;">' +
      '<div style="font-weight:600;font-size:0.85rem;margin-bottom:4px;">' + h.name +
      ' <button class="btn btn-danger btn-sm" style="float:left;padding:2px 6px;" onclick="removeDecreeHeader(\'' + h.id + '\')">×</button></div>' +
      '<label class="check-label"><input type="checkbox" ' + (h.subjectDecree !== false ? 'checked' : '') +
      ' onchange="toggleDecreeFlag(\'' + h.id + '\',\'subjectDecree\',this.checked)"> مشمول حکم</label> ' +
      '<label class="check-label"><input type="checkbox" ' + (h.subjectEid !== false ? 'checked' : '') +
      ' onchange="toggleDecreeFlag(\'' + h.id + '\',\'subjectEid\',this.checked)"> مشمول عیدی/سنوات</label>' +
      '<div style="margin-top:6px;padding-top:6px;border-top:1px dashed #99f6e4;">' + body + '</div></div>';
  }).join('');
}

function toggleDecreeFlag(id, flag, val) {
  const h = (data.decreeHeaders || []).find(function(x) { return x.id === id; });
  if (h) { h[flag] = val; renderDecreeTable(); saveToCache(); }
}

function toggleDecreeHeaderContract(hid, ctId, on) {
  var h = (data.decreeHeaders || []).find(function(x) { return x && String(x.id) === String(hid); });
  if (!h) return;
  if (!Array.isArray(h.contractTypes)) h.contractTypes = [];
  // اگر قبلاً خالی بود (= همه)، هنگام اولین تغییر لیست همه را پر کن و سپس یکی را بردار
  if (!h.contractTypes.length) {
    try {
      var all = [];
      getKnownCtOptionsForDecree().forEach(function(o) { all.push(o.id || o); });
      document.querySelectorAll('.decree-ct-filter').forEach(function(cb) {
        if (cb.value && all.indexOf(cb.value) < 0) all.push(cb.value);
      });
      if (!all.length) all = ['normal', 'daily', 'hourly'];
      h.contractTypes = all.slice();
    } catch (e) { h.contractTypes = ['normal', 'daily', 'hourly']; }
  }
  var i = h.contractTypes.indexOf(ctId);
  if (on && i < 0) h.contractTypes.push(ctId);
  if (!on && i >= 0) h.contractTypes.splice(i, 1);
  // اگر همه انواع انتخاب شدند → خالی بگذار (= همه)
  try {
    var allCts = [];
    getKnownCtOptionsForDecree().forEach(function(o) { allCts.push(o.id || o); });
    if (allCts.length && h.contractTypes.length >= allCts.length) h.contractTypes = [];
  } catch (e2) {}
  renderDecreeHeaders();
  renderDecreeTable();
  saveToCache();
}

/**
 * جمع حکم / مشمول عیدی:
 * فقط هدرهایی که برای قرارداد کارمند فعال‌اند و مبلغ > 0 دارند.
 * اگر decreeValues خالی بود از customItems کارت با نام منطبق پر می‌شود.
 */
function getDecreeEmpTotals(code) {
  const emp = (data.employees || []).find(function(e) { return e && String(e.code) === String(code); });
  const headers = emp ? getDecreeHeadersForEmp(emp) : ensureDecreeHeaders();
  const vals = (data.decreeValues && (data.decreeValues[code] || data.decreeValues[String(code)])) || {};
  let decreeSum = 0, eidSum = 0;
  headers.forEach(function(h) {
    var amt = Number(vals[h.id]) || 0;
    if (!(amt > 0) && emp) {
      // fallback از آیتم سفارشی کارت با نام یکسان
      try {
        var hn = normDecreeName(h.name || h.id);
        (emp.customItems || []).forEach(function(ci) {
          if (!ci || !ci.name) return;
          if (ci.isDeduction || ci.enabled === false) return;
          if (normDecreeName(ci.name) === hn) {
            var a = Number(ci.amount) || 0;
            if (a > 0) amt = a;
          }
        });
        // حقوق پایه / سنوات
        if (!(amt > 0) && isDecreeBasicHeader(h) && emp.basicSalary != null) amt = Number(emp.basicSalary) || 0;
        if (!(amt > 0) && isDecreeSeniorityHeader(h) && emp.seniorityBase != null) amt = Number(emp.seniorityBase) || 0;
      } catch (eFb) {}
    }
    if (!(amt > 0)) return; // صفر در جمع لحاظ نشود
    if (h.subjectDecree !== false) decreeSum += amt;
    if (h.subjectEid !== false) eidSum += amt;
  });
  return { decreeSum: decreeSum, eidSum: eidSum };
}

function isDecreeBasicHeader(h) {
  if (!h) return false;
  if (String(h.id) === 'basic' || String(h.id) === 'basicSalary') return true;
  var n = normDecreeName(h.name || '');
  return /^حقوق (و مزد )?پایه( ماهانه)?$/.test(n) || n === 'حقوق پایه' || n.indexOf('حقوق پایه') === 0;
}
function isDecreeSeniorityHeader(h) {
  if (!h) return false;
  if (String(h.id) === 'seniorityBase' || String(h.id) === 'seniority') return true;
  var n = normDecreeName(h.name || '');
  return /^پایه سنوات( ماهانه)?$/.test(n) || n === 'پایه سنوات' || n.indexOf('پایه سنوات') === 0;
}

/**
 * همگام‌سازی کامل کارت → حکم:
 * - حقوق پایه و پایه سنوات
 * - همه آیتم‌های سفارشی فعال با مبلغ > 0 که نامشان با یک هدر حکم یکی است
 * forceOverwrite: اگر true باشد حتی مقادیر قبلی حکم را از کارت بازنویسی می‌کند
 */
function syncCardSalaryToDecree(emp, forceOverwrite) {
  if (!emp || emp.code == null) return;
  if (!data.decreeValues) data.decreeValues = {};
  var code = String(emp.code);
  if (!data.decreeValues[code]) data.decreeValues[code] = {};
  var vals = data.decreeValues[code];
  var headers = getDecreeHeadersForEmp(emp);

  headers.forEach(function(h) {
    if (isDecreeBasicHeader(h)) {
      if (emp.basicSalary != null && emp.basicSalary !== '') vals[h.id] = Number(emp.basicSalary) || 0;
    }
    if (isDecreeSeniorityHeader(h)) {
      if (emp.seniorityBase != null && emp.seniorityBase !== '') vals[h.id] = Number(emp.seniorityBase) || 0;
    }
  });

  // آیتم‌های سفارشی کارت → هدرهای هم‌نام
  (emp.customItems || []).forEach(function(ci) {
    if (!ci || !ci.name) return;
    if (ci.isDeduction || ci.enabled === false || String(ci.enabled || '').trim() === 'غیرفعال') return;
    var amt = Number(ci.amount) || 0;
    if (!(amt > 0)) return;
    var cn = normDecreeName(ci.name);
    headers.forEach(function(h) {
      if (normDecreeName(h.name || h.id) !== cn) return;
      var cur = Number(vals[h.id]) || 0;
      if (forceOverwrite || !(cur > 0)) {
        vals[h.id] = amt;
      }
    });
  });
}

/** مبالغ حکم برای پایه/سنوات → کارت کارمند */
function syncDecreeSalaryToCard(code) {
  if (code == null) return;
  var emp = (data.employees || []).find(function(e) { return e && String(e.code) === String(code); });
  if (!emp) return;
  var vals = (data.decreeValues && data.decreeValues[String(code)]) || {};
  var headers = typeof ensureDecreeHeaders === 'function' ? ensureDecreeHeaders() : (data.decreeHeaders || []);
  var bas = null, sen = null;
  headers.forEach(function(h) {
    if (isDecreeBasicHeader(h) && vals[h.id] != null && vals[h.id] !== '') {
      bas = (bas == null ? 0 : bas) + (Number(vals[h.id]) || 0);
    }
    if (isDecreeSeniorityHeader(h) && vals[h.id] != null && vals[h.id] !== '') {
      sen = (sen == null ? 0 : sen) + (Number(vals[h.id]) || 0);
    }
  });
  if (bas != null) emp.basicSalary = bas;
  if (sen != null) emp.seniorityBase = sen;
}
function syncAllCardSalaryToDecree() {
  (data.employees || []).forEach(function(emp) { try { syncCardSalaryToDecree(emp); } catch (e) {} });
}
function syncAllCardItemsToDecree(forceOverwrite) {
  (data.employees || []).forEach(function(emp) {
    if (!emp || emp.status === 'inactive') return;
    try { syncCardSalaryToDecree(emp, !!forceOverwrite); } catch (e) {}
  });
}

function applyDecreeFilters() {
  renderDecreeTable();
}

function renderDecreeTable() {
  const year = Number(document.getElementById('decreeYear') && document.getElementById('decreeYear').value) || 1405;
  const headers = getVisibleDecreeHeaders();
  var emps = getActiveEmployees();
  try { emps = filterEmployeesBySheet('decree', emps); } catch (eF) {}
  const wrap = document.getElementById('decreeTableWrap');
  if (!wrap) return;
  if (!emps.length) {
    wrap.innerHTML = '<div class="empty">کارمند فعالی با این فیلتر نیست.</div>';
    return;
  }
  if (!headers.length) {
    wrap.innerHTML = '<div class="empty">هدری برای قرارداد(های) انتخاب‌شده تعریف نشده. از پنل «هدرهای حکم» هدر اضافه کنید یا قراردادهای هدر را تنظیم کنید.</div>';
    return;
  }
  // همگام‌سازی خودکار کارت → حکم (پایه + سفارشی‌های هم‌نام با هدر)
  try { syncAllCardItemsToDecree(false); } catch (eSync) {}

  let head = '<tr><th>کد</th><th>نام</th><th>نوع قرارداد</th><th>تاریخ استخدام</th>';
  headers.forEach(function(h) { head += '<th>' + h.name + '</th>'; });
  head += '<th>جمع حکم</th><th>جمع مشمول عیدی/سنوات</th></tr>';

  const body = emps.map(function(emp) {
    if (!data.decreeValues[emp.code]) data.decreeValues[emp.code] = {};
    try { syncCardSalaryToDecree(emp, false); } catch (e1) {}
    const vals = data.decreeValues[emp.code];
    const empHeaders = getDecreeHeadersForEmp(emp);
    const empHeaderIds = {};
    empHeaders.forEach(function(h) { empHeaderIds[h.id] = true; });

    headers.forEach(function(h) {
      if (!empHeaderIds[h.id]) return;
      var v = vals[h.id] != null ? vals[h.id] : 0;
      if (isDecreeBasicHeader(h) && emp.basicSalary != null && emp.basicSalary !== '') v = Number(emp.basicSalary) || 0;
      if (isDecreeSeniorityHeader(h) && emp.seniorityBase != null && emp.seniorityBase !== '') v = Number(emp.seniorityBase) || 0;
      // اگر هنوز صفر است، از کارت سفارشی بگیر
      if (!(Number(v) > 0)) {
        var hn = normDecreeName(h.name || h.id);
        (emp.customItems || []).forEach(function(ci) {
          if (!ci || !ci.name || ci.isDeduction || ci.enabled === false) return;
          if (normDecreeName(ci.name) === hn) {
            var a = Number(ci.amount) || 0;
            if (a > 0) v = a;
          }
        });
      }
      vals[h.id] = v;
    });
    const tots = getDecreeEmpTotals(emp.code);
    var ctLab = (typeof contractTypeLabel === 'function') ? contractTypeLabel(emp.contractType || 'normal') : (emp.contractType || 'normal');
    let cells = '<td>' + emp.code + '</td><td>' + emp.fullName + '</td><td>' + ctLab + '</td><td>' + (emp.hireDate || '—') + '</td>';
    headers.forEach(function(h) {
      if (!empHeaderIds[h.id]) {
        cells += '<td style="text-align:center;color:#94a3b8;background:#f8fafc;">—</td>';
        return;
      }
      var v = vals[h.id] != null ? vals[h.id] : 0;
      cells += '<td style="text-align:left;padding:6px 8px;' + (!(Number(v) > 0) ? 'color:#94a3b8;' : '') + '">' + formatNumber(v) + '</td>';
    });
    cells += '<td style="font-weight:700;color:#0f766e;">' + formatNumber(tots.decreeSum) + '</td>';
    cells += '<td style="font-weight:700;color:#16a34a;">' + formatNumber(tots.eidSum) + '</td>';
    return '<tr>' + cells + '</tr>';
  }).join('');
  wrap.innerHTML = '<table><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' +
    '<p style="font-size:0.72rem;color:#64748b;margin-top:8px;">جمع حکم فقط از هدرهای مشمولِ قرارداد همان کارمند با مبلغ غیرصفر محاسبه می‌شود. مقادیر از کارت کارمند (آیتم‌های سفارشی هم‌نام با هدر) به‌صورت خودکار پر می‌شوند. ستون «—» یعنی این هدر برای نوع قرارداد آن نفر تعریف نشده است.</p>';
}
function setDecreeValue(code, hid, val) {
  if (!data.decreeValues[code]) data.decreeValues[code] = {};
  data.decreeValues[code][hid] = Number(val) || 0;
  try {
    var h = (data.decreeHeaders || []).find(function(x){ return x && String(x.id) === String(hid); });
    if (h && (isDecreeBasicHeader(h) || isDecreeSeniorityHeader(h))) syncDecreeSalaryToCard(code);
  } catch (eSet) {}
  const tots = getDecreeEmpTotals(code);
  const rows = document.querySelectorAll('#decreeTableWrap tbody tr');
  rows.forEach(function(tr) {
    if (tr.cells[0] && tr.cells[0].textContent === code) {
      const n = tr.cells.length;
      if (n >= 2) {
        tr.cells[n - 2].textContent = formatNumber(tots.decreeSum);
        tr.cells[n - 1].textContent = formatNumber(tots.eidSum);
      }
    }
  });
}
function saveDecree() {
  if (!requireRole(['admin','operator'], 'ابتدا وارد شوید.')) return;
  try {
    syncAllCardItemsToDecree(false);
    Object.keys(data.decreeValues || {}).forEach(function(code) {
      try { syncDecreeSalaryToCard(code); } catch (e2) {}
    });
  } catch (eS) {}
  addChangeLog('حکم', document.getElementById('decreeYear').value, 'ذخیره شیت حکم');
  saveToCache();
  try { if (typeof renderEmployees === 'function') renderEmployees(); } catch (eR) {}
  alert('حکم ذخیره شد. حقوق پایه، پایه سنوات و آیتم‌های هم‌نام کارت با حکم همگام شد.');
}

