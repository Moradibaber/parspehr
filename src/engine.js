// AUTO-GENERATED payroll engine. Runs ONLY on the server (never sent to browsers).
// Functions are copied verbatim from the original app; only screen/permission parts were removed.
export function makeEngine(data) {
function isLunchItemName(name) {
var s = String(name || '').replace(/\u200c/g, '').replace(/\s+/g, ' ').trim().replace(/^تعداد\s+/, '');
return /ناهار|غذا|خوراک|غذایی/.test(s);
}
function defaultMonthDaysMap() {
return {1:31,2:31,3:31,4:31,5:31,6:31,7:30,8:30,9:30,10:30,11:30,12:29};
}

function getMonthDaysMapForYear(year) {
year = String(year || data.settings.currentYear || 1405);
if (!data.settings.monthDaysByYear) data.settings.monthDaysByYear = {};
if (!data.settings.monthDaysByYear[year]) {
// اگر برای این سال تعریف نشده، از پیش‌فرض تقویم یا از monthDays قدیمی کپی کن
data.settings.monthDaysByYear[year] = Object.assign({}, data.settings.monthDays || defaultMonthDaysMap());
}
return data.settings.monthDaysByYear[year];
}

function getMonthDays(year, month) {
month = Number(month);
const md = getMonthDaysMapForYear(year);
if (md && md[month] != null && Number(md[month]) > 0) return Number(md[month]);
if (month >= 1 && month <= 6) return 31;
if (month >= 7 && month <= 11) return 30;
return 29;
}

function parseJalali(str) {
if (!str) return null;
const p = str.replace(/\//g,'-').split('-').map(Number);
if (p.length < 3) return null;
return { y:p[0], m:p[1], d:p[2] };
}

function yearsOfService(hireStr, payYear, payMonth) {
const h = parseJalali(hireStr);
if (!h) return 0;
let years = payYear - h.y;
if (payMonth < h.m || (payMonth === h.m && 1 < h.d)) years--;
return Math.max(0, years);
}

function maxWorkDaysForEmployee(emp, year, month) {
const monthDays = getMonthDays(year, month) || 30;
if (!emp) return monthDays;
let startDay = 1;
let endDay = monthDays;
const hire = parseJalali(emp.hireDate);
if (hire && hire.y === Number(year) && hire.m === Number(month)) {
startDay = Math.max(1, Math.min(monthDays, hire.d || 1));
} else if (hire) {
// اگر هنوز استخدام نشده
if (hire.y > Number(year) || (hire.y === Number(year) && hire.m > Number(month))) {
return 0;
}
}
const end = parseJalali(emp.endDate);
if (end && end.y === Number(year) && end.m === Number(month)) {
endDay = Math.max(1, Math.min(monthDays, end.d || monthDays));
} else if (end) {
// اگر قبلاً پایان یافته
if (end.y < Number(year) || (end.y === Number(year) && end.m < Number(month))) {
return 0;
}
}
if (endDay < startDay) return 0;
return endDay - startDay + 1;
}

function findAllowanceFlags(name) {
const a = data.allowances.find(x => x.name === name);
return a ? { ins: !!a.ins, tax: !!a.tax } : { ins: true, tax: true };
}

function getActiveEmployees() { return data.employees.filter(e => e.status !== 'inactive'); }

function nameStartsWithDeductionOrArrears(name) {
const n = String(name || '').trim();
if (!n) return false;
// شروع با کسورات / کسر / معوقه
return /^(کسورات|کسر|معوقه)(?=$|[^\u0600-\u06FFa-zA-Z0-9])/.test(n);
}

function isNameDeductionItem(name) {
const n = String(name || '').trim();
if (!n) return false;
return /^(کسورات|کسر)(?=$|[^\u0600-\u06FFa-zA-Z0-9])/.test(n);
}

function isNameArrearsItem(name) {
const n = String(name || '').trim();
if (!n) return false;
return /^معوقه(?=$|[^\u0600-\u06FFa-zA-Z0-9])/.test(n);
}

function isDeductionOrArrearsItem(ci) {
if (!ci) return true;
if (ci.isDeduction) return true;
const n = String(ci.name || '').trim();
if (!n) return true;
return nameStartsWithDeductionOrArrears(n);
}

function isActiveAllowance(a) { return !!(a && a.name && typeof a.name === 'string' && !String(a.name).startsWith('آیتم جدید')); }

function defaultTaxBrackets1405() {
return [
{ upTo: 400000000, rate: 0 },
{ upTo: 800000000, rate: 10 },
{ upTo: 1000000000, rate: 15 },
{ upTo: 1200000000, rate: 20 },
{ upTo: 1400000000, rate: 25 },
{ upTo: null, rate: 30 }
 ];
}

function ensureTaxBrackets() {
if (!data.settings.taxBrackets || !data.settings.taxBrackets.length) {
data.settings.taxBrackets = defaultTaxBrackets1405();
}
return data.settings.taxBrackets;
}

function calcIncomeTax(taxable) {
const amount = Math.max(0, Number(taxable) || 0);
if (amount <= 0) return 0;
const brackets = ensureTaxBrackets().slice().sort(function(a, b) {
const au = (a.upTo == null || a.upTo === '') ? Infinity : Number(a.upTo);
const bu = (b.upTo == null || b.upTo === '') ? Infinity : Number(b.upTo);
return au - bu;
});
// آستانه‌ها و اختلاف نرخ‌ها (مثل ستون F و G اکسل)
// پله نرخ ۰ با سقف ۴۰۰م → آستانه اول ۴۰۰م با دلتای نرخ پله بعدی (۱۰٪)
const thresholds = [];
const deltas = [];
let prevRate = 0;
for (let i = 0; i < brackets.length; i++) {
const ratePct = Number(brackets[i].rate) || 0;
const delta = ratePct - prevRate;
if (i === 0 && ratePct === 0) {
// معافیت: آستانه در SUMPRODUCT همان سقف این پله است، دلتا از پله بعد می‌آید
prevRate = 0;
continue;
}
// آستانه شروع این نرخ = سقف پله قبلی (اگر پله اول غیرصفر باشد، آستانه ۰)
let thr = 0;
if (i > 0) {
const pu = brackets[i - 1].upTo;
thr = (pu == null || pu === '') ? 0 : Number(pu);
}
if (delta !== 0) {
thresholds.push(thr);
deltas.push(delta / 100);
}
prevRate = ratePct;
}
// اگر پله اول نرخ ۰ بود و سقف داشت، اولین آستانه باید سقف پله ۰ باشد
if (brackets.length && (Number(brackets[0].rate) || 0) === 0) {
const firstCap = brackets[0].upTo;
if (firstCap != null && firstCap !== '' && thresholds.length) {
thresholds[0] = Number(firstCap);
}
}
let tax = 0;
for (let i = 0; i < thresholds.length; i++) {
if (amount > thresholds[i]) {
tax += (amount - thresholds[i]) * deltas[i];
}
}
return Math.round(tax);
}

function defaultInsuranceCeilings() {
return {
29: { maxBase: 1124995550, employee7: 78749689, employer23: 258748977 },
30: { maxBase: 1163788500, employee7: 81465195, employer23: 267671355 },
31: { maxBase: 1202581450, employee7: 84180702, employer23: 276593734 }
};
}

function ensureInsuranceCeilings() {
if (!data.settings.insuranceCeilings) data.settings.insuranceCeilings = defaultInsuranceCeilings();
[29, 30, 31].forEach(function(d) {
if (!data.settings.insuranceCeilings[d]) {
data.settings.insuranceCeilings[d] = defaultInsuranceCeilings()[d];
}
});
return data.settings.insuranceCeilings;
}

function getSuppInsurancePerPerson() {
const s = data.settings || {};
const keys = ['suppInsurancePerPerson', 'supplementaryInsurancePerPerson', 'suppInsPerPerson', 'suppInsuranceAmount', 'bimeTakmiliPerPerson'];
for (let i = 0; i < keys.length; i++) {
const v = Number(s[keys[i]]);
if (v > 0) return Math.round(v);
}
// از لیست مزایا/کسورات سراسری اگر آیتمی با این نام باشد
const allows = data.allowances || [];
for (let i = 0; i < allows.length; i++) {
const a = allows[i];
if (!a || !a.name) continue;
if (/بیمه\sتکمیلی/.test(String(a.name)) && (a.isDeduction || /کسر/.test(String(a.name)))) {
const v = Number(a.amount) || 0;
if (v > 0) return Math.round(v);
}
}
return 0;
}
function getEligibleChildrenCount(emp) {
if (!emp) return 0;
var n = 0;
function isElig(v) { return v === true || v === 1 || v === '1' || v === 'true' || v === 'بله'; }
// منبع اصلی: لیست اعضای خانواده
if (emp.family && Array.isArray(emp.family.members)) {
emp.family.members.forEach(function (m) {
if (!m) return;
var rel = String(m.relation || '');
if ((rel === 'فرزند' || rel === 'child') && isElig(m.eligibleChildAllowance)) n++;
});
return n;
}
if (emp.family && Array.isArray(emp.family.children) && emp.family.children.length) {
emp.family.children.forEach(function (c) { if (c && isElig(c.eligibleChildAllowance)) n++; });
return n;
}
// اگر لیست خانواده روی payload کلاینت نبود، از شمارنده همگام‌شده سرور
if (emp.childrenEligibleCount != null && emp.childrenEligibleCount !== '') {
return Math.max(0, Number(emp.childrenEligibleCount) || 0);
}
return 0;
}
function getEmpSuppInsuranceCount(emp) {
if (!emp) return 0;
if (emp.suppInsurance && Array.isArray(emp.suppInsurance.deducted) && emp.suppInsurance.deducted.length) {
return emp.suppInsurance.deducted.length;
}
if (emp.suppInsurance && emp.suppInsurance.deductCount != null && emp.suppInsurance.deductCount !== '') {
return Math.max(0, Number(emp.suppInsurance.deductCount) || 0);
}
if (emp.suppInsuranceDeductCount != null && emp.suppInsuranceDeductCount !== '') {
return Math.max(0, Number(emp.suppInsuranceDeductCount) || 0);
}
// از customItem تعداد
var items = emp.customItems || emp.customs || [];
for (var i = 0; i < items.length; i++) {
var ci = items[i];
if (!ci || !/بیمه\sتکمیلی/.test(String(ci.name || ''))) continue;
if (ci.enabled === false) continue;
var q = Number(ci.qtyDefault != null ? ci.qtyDefault : ci.qty);
if (q > 0) return q;
}
return 0;
}

function getInsuranceCeilingRow(monthDays) {
const map = ensureInsuranceCeilings();
const md = Number(monthDays) || 30;
if (map[md]) return map[md];
// تناسب از ماه ۳۰ روزه
const base = map[30] || defaultInsuranceCeilings()[30];
const f = md / 30;
return {
maxBase: Math.round(base.maxBase * f),
employee7: Math.round(base.employee7 * f),
employer23: Math.round(base.employer23 * f)
};
}

function calcEmployeeInsurance(insBase, workDays, monthDays, ratePct) {
const rate = (ratePct != null ? ratePct : (data.settings.insEmployee || 7)) / 100;
const md = Number(monthDays) || 30;
const wd = Math.max(0, Number(workDays) || 0);
const ratio = md > 0 ? Math.min(1, wd / md) : 1;
const row = getInsuranceCeilingRow(md);
const maxBasePeriod = row.maxBase * ratio;
const maxEmpPeriod = row.employee7 * ratio;
const cappedBase = Math.min(Math.max(0, Number(insBase) || 0), maxBasePeriod);
let ins = Math.round(cappedBase * rate);
const empCap = Math.round(maxEmpPeriod);
if (empCap > 0) ins = Math.min(ins, empCap);
return ins;
}

function monthsFromStart(y1, m1, y2, m2) {
return (Number(y2) - Number(y1)) * 12 + (Number(m2) - Number(m1));
}

function isCustomItemInDuration(ci, year, month) {
if (!ci) return false;
const dur = ci.duration;
if (dur == null || dur === '' || dur === 'always') return true;
const n = Number(dur);
if (!n || n < 1) return true;
const sy = Number(ci.startYear);
const sm = Number(ci.startMonth);
if (!sy || !sm) return true;
const diff = monthsFromStart(sy, sm, year, month);
if (diff < 0) return false;
return diff < n;
}

function isCustomItemActive(ci, year, month) {
if (!ci) return false;
// غیرفعال در کارت: محاسبه نشود (تعداد خالص / تعداد / کارکرد)
if (ci.enabled === false || ci.enabled === 0) return false;
if (String(ci.enabled || '').trim() === 'غیرفعال') return false;
return isCustomItemInDuration(ci, year, month);
}

function ensureDecreeHeaders() {
if (!data.decreeHeaders) data.decreeHeaders = [];
if (!data.decreeValues) data.decreeValues = {};
return data.decreeHeaders;
}

function _normDecreeName(s) {
return String(s == null ? '' : s).replace(/[\u200c\u200d\u200e\u200f\u00a0]/g,'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,' ').trim();
}

function _headerAppliesToContract(h, contractType) {
if (!h) return false;
var cts = h.contractTypes;
if (!cts || !Array.isArray(cts) || !cts.length) return true;
var ct = String(contractType || 'normal').trim() || 'normal';
return cts.indexOf(ct) >= 0;
}

function getDecreeEmpTotals(code) {
const headersAll = ensureDecreeHeaders();
const vals = (data.decreeValues && (data.decreeValues[code] || data.decreeValues[String(code)])) || {};
var emp = null;
try {
  var empList = (data.employees || []);
  for (var ei = 0; ei < empList.length; ei++) {
    if (empList[ei] && String(empList[ei].code) === String(code)) { emp = empList[ei]; break; }
  }
} catch (eE) {}
const headers = headersAll.filter(function(h) {
  return _headerAppliesToContract(h, emp && emp.contractType);
});
let decreeSum = 0, eidSum = 0;
headers.forEach(function(h) {
var amt = Number(vals[h.id]) || 0;
if (!(amt > 0)) {
  try {
    var hnm = _normDecreeName(h.name || h.id);
    (emp && emp.customItems || []).forEach(function(ci) {
      if (!ci || !ci.name) return;
      if (ci.isDeduction || ci.enabled === false) return;
      var cn = _normDecreeName(ci.name);
      if (cn === hnm) {
        var ca = Number(ci.amount) || 0;
        if (ca > 0) amt = ca;
      }
    });
    // حقوق پایه / سنوات از کارت
    if (!(amt > 0) && emp) {
      var hn2 = hnm;
      if (/^حقوق (و مزد )?پایه/.test(hn2) || hn2 === 'حقوق پایه') {
        amt = Number(emp.basicSalary) || 0;
      } else if (/^پایه سنوات/.test(hn2) || hn2 === 'پایه سنوات') {
        amt = Number(emp.seniorityBase) || 0;
      }
    }
  } catch (eFb) {}
}
if (!(amt > 0)) return;
if (h.subjectDecree !== false) decreeSum += amt;
if (h.subjectEid !== false) eidSum += amt;
});
return { decreeSum: decreeSum, eidSum: eidSum };
}

/** فرمول ساده و امن: فقط اعداد و + - * / ( ) و متغیرهای مجاز */
function evalSimpleFormula(expr, vars) {
if (!expr || !String(expr).trim()) return null;
let e = String(expr).trim();
// جایگزینی متغیرها
e = e.replace(/[A-Za-z_][A-Za-z0-9_]*/g, function(name) {
if (Object.prototype.hasOwnProperty.call(vars, name)) return String(Number(vars[name]) || 0);
return '0';
});
if (!/^[0-9.\s+\-*/()]+$/.test(e)) return null;
try {
const v = Function('"use strict"; return (' + e + ');')();
if (typeof v !== 'number' || !isFinite(v)) return null;
return v;
} catch (err) {
return null;
}
}

function getAnnualLeaveDaysFromPolicy(emp) {
const pol = (data.settings && data.settings.leavePolicy) || {};
let annual = Number(pol.annualDays);
if (isNaN(annual) || annual < 0) annual = 30;
const grp = String((emp && emp.group) || '').trim();
if (grp && pol.byGroup && pol.byGroup[grp] != null && pol.byGroup[grp] !== '') {
const n = Number(pol.byGroup[grp]);
if (!isNaN(n) && n >= 0) annual = n;
} else {
const ct = String((emp && emp.contractType) || 'normal').trim() || 'normal';
if (pol.byContractType && pol.byContractType[ct] != null && pol.byContractType[ct] !== '') {
const n = Number(pol.byContractType[ct]);
if (!isNaN(n) && n >= 0) annual = n;
}
}
return annual;
}

function getYearWorkAndLeave(emp, year, leaveCeiling) {
let workDays = 0, leaveUsed = 0, hourlyLeave = 0;
// اگر تسویه وسط سال ثبت شده، فقط از ماه بعد از تسویه تا پایان سال
var startM = 1;
try {
  var ps = emp && emp.partialSettlements && emp.partialSettlements[String(year)];
  if (ps && Number(ps.untilMonth) >= 1 && Number(ps.untilMonth) < 12) {
    startM = Number(ps.untilMonth) + 1;
  }
} catch (ePs) {}
for (let m = startM; m <= 12; m++) {
const key = year + '-' + m;
const row = (data.monthlyData[key] && data.monthlyData[key][emp.code]) || null;
if (!row) continue;
workDays += Number(row.workDays) || 0;
leaveUsed += Number(row.leaveDays) || 0;
hourlyLeave += Number(row.hourlyLeave) || 0;
}
// مرخصی ساعتی ≈ روز (۷.۳۳ ساعت = ۱ روز)
leaveUsed += hourlyLeave / 7.33;
// اگر leaveUsedYear روی کارت کارمند بیشتر باشد، همان را ملاک بگیر
if (emp && emp.leaveUsedYear != null && Number(emp.leaveUsedYear) > leaveUsed) {
leaveUsed = Number(emp.leaveUsedYear);
}
const annualDays = getAnnualLeaveDaysFromPolicy(emp);
const ceiling = (leaveCeiling != null && !isNaN(Number(leaveCeiling)) && Number(leaveCeiling) >= 0)
? Number(leaveCeiling)
: annualDays;
// استحقاقی = تناسب کارکرد همین سال با سقف سیاست (مثلاً ۳۰ روز به ازای ۳۶۵ روز سال)
// بازه: از ابتدای سال محاسبه (یا استخدام اگر در همین سال باشد از نظر تناسب کارکرد) تا ماه‌هایی که کارکرد ثبت شده
const entitledLeave = (workDays / 365) * annualDays;
// مانده محاسبه = استحقاقی − استفاده‌شده (از شیت ماهانه همان سال)
// leaveBalance کارت فقط سقف پایین‌تر می‌گذارد تا بیش از مانده واقعی پرداخت نشود
let remaining = entitledLeave - leaveUsed;
if (emp && emp.leaveBalance != null && emp.leaveBalance !== '') {
const bal = Number(emp.leaveBalance);
if (!isNaN(bal) && bal < remaining) {
remaining = bal;
}
}
// قابل پرداخت = حداقل(مانده، سقف) — مانده منفی یعنی بدهی/کسر
const payableLeave = Math.min(remaining, ceiling);
return {
workDays: workDays,
leaveUsed: leaveUsed,
entitledLeave: entitledLeave,
remainingLeave: remaining,
payableLeave: payableLeave,
leaveCeiling: ceiling,
annualDaysPolicy: annualDays,
effectiveDays: workDays
};
}

function calcEidAmount(dailyWage, effectiveDays, minDailyLegal) {
const ratio = Math.min(1, Math.max(0, effectiveDays / 365));
let eid = dailyWage * 60 * ratio;
const legalMax = (minDailyLegal || 5541850) * 90 * ratio;
const legalMin = (minDailyLegal || 5541850) * 60 * ratio;
if (dailyWage < (minDailyLegal || 5541850)) {
eid = legalMin;
}
if (eid > legalMax) eid = legalMax;
return Math.round(eid);
}

function calcSeveranceAmount(dailyWage, effectiveDays) {
return Math.round(dailyWage * 30 * Math.min(1, Math.max(0, effectiveDays / 365)));
}

function calcEidTax(eidAmount) {
const exempt = 400000000;
const excess = Math.max(0, (Number(eidAmount) || 0) - exempt);
return Math.round(excess * 0.10);
}

function calcLeavePayAmount(decreeSum, basicSalary, payableLeaveDays) {
const base = (Number(decreeSum) > 0) ? Number(decreeSum) : (Number(basicSalary) || 0);
const daily = base / 30;
return Math.round(daily * (Number(payableLeaveDays) || 0));
}

function applyTransferredAdjustmentsToResults(key, results) {
const list = (data.transferredAdjustments && data.transferredAdjustments[key]) || [];
if (!list.length || !results || !results.length) return results;
results.forEach(function(r) {
const adjs = list.filter(function(a) { return String(a.code) === String(r.code); });
if (!adjs.length) return;
adjs.forEach(function(a) {
if (!r.itemDetails) r.itemDetails = [];
(a.itemDetails || []).forEach(function(it) {
// ردیف‌های مالیات/بیمه اصلاحی جداگانه در جمع بیمه/مالیات اعمال می‌شوند؛ در شرح هم نمایش داده شوند
r.itemDetails.push({
name: it.name + (a.fromKey ? ' (از ' + a.fromKey + ')' : ''),
amount: it.amount,
isAdjustment: true,
noTax: true,
noIns: true,
isDeduction: it.isDeduction || (Number(it.amount) < 0)
});
});
// فقط مابه‌التفاوت ازپیش‌محاسبه‌شده — بدون محاسبه مجدد مالیات/بیمه روی مبلغ اصلاح
r.gross = Math.round((Number(r.gross) || 0) + (Number(a.gross) || 0));
r.insurance = Math.round((Number(r.insurance) || 0) + (Number(a.insurance) || 0));
r.tax = Math.round((Number(r.tax) || 0) + (Number(a.tax) || 0));
r.net = Math.round((Number(r.net) || 0) + (Number(a.net) || 0));
r.hasTransferredAdjustment = true;
r.adjustmentNote = 'اصلاحات ماه‌های قبل بدون محاسبه مجدد مالیات/بیمه لحاظ شد';
});
});
return results;
}

function getAnnualTaxBrackets() {
return ensureTaxBrackets().map(function(b) {
return {
upTo: (b.upTo == null || b.upTo === '') ? null : Number(b.upTo) * 12,
rate: Number(b.rate) || 0
};
});
}

function calcIncomeTaxWithBrackets(taxable, bracketsIn) {
const amount = Math.max(0, Number(taxable) || 0);
if (amount <= 0) return 0;
const brackets = (bracketsIn || ensureTaxBrackets()).slice().sort(function(a, b) {
const au = (a.upTo == null || a.upTo === '') ? Infinity : Number(a.upTo);
const bu = (b.upTo == null || b.upTo === '') ? Infinity : Number(b.upTo);
return au - bu;
});
const thresholds = [];
const deltas = [];
let prevRate = 0;
for (let i = 0; i < brackets.length; i++) {
const ratePct = Number(brackets[i].rate) || 0;
const delta = ratePct - prevRate;
if (i === 0 && ratePct === 0) {
prevRate = 0;
continue;
}
let thr = 0;
if (i > 0) {
const pu = brackets[i - 1].upTo;
thr = (pu == null || pu === '') ? 0 : Number(pu);
}
if (delta !== 0) {
thresholds.push(thr);
deltas.push(delta / 100);
}
prevRate = ratePct;
}
if (brackets.length && (Number(brackets[0].rate) || 0) === 0) {
const firstCap = brackets[0].upTo;
if (firstCap != null && firstCap !== '' && thresholds.length) {
thresholds[0] = Number(firstCap);
}
}
let tax = 0;
for (let i = 0; i < thresholds.length; i++) {
if (amount > thresholds[i]) tax += (amount - thresholds[i]) * deltas[i];
}
return Math.round(tax);
}

function calcIncomeTaxAnnual(taxableAnnual) {
return calcIncomeTaxWithBrackets(taxableAnnual, getAnnualTaxBrackets());
}

function getYtdTaxInfo(code, year, upToMonthExclusive) {
let taxable = 0, withheld = 0, monthCount = 0;
const codeStr = String(code);
for (let m = 1; m < upToMonthExclusive; m++) {
const rows = (data.payrolls[year + '-' + m]) || [];
const r = rows.find(function(x) { return String(x.code) === codeStr; });
if (!r) continue;
taxable += estimateTaxableFromPayrollRow(r);
withheld += Number(r.tax) || 0;
monthCount += 1;
}
return { taxable: taxable, withheld: withheld, monthCount: monthCount };
}

function estimateTaxableFromPayrollRow(r) {
if (r.taxable != null && r.taxable !== '') return Math.max(0, Number(r.taxable) || 0);
if (r.taxBase != null) return Math.max(0, (Number(r.taxBase) || 0) - (Number(r.insurance) || 0));
return Math.max(0, (Number(r.gross) || 0) - (Number(r.insurance) || 0));
}

function isSpecialStatus(emp) {
return emp && (emp.status === 'sick' || emp.status === 'suspend');
}

function parseJalaliParts(str) {
if (!str) return null;
const m = String(str).trim().match(/(\d{4})/-/-/);
if (!m) return null;
return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

function countSpecialDaysInMonth(emp, year, month) {
if (!emp) return 0;
// فقط وقتی وضعیت فعلی استعلاجی/تعلیق است، یا تاریخ‌ها پر باشد
const start = parseJalaliParts(emp.statusStart);
const end = parseJalaliParts(emp.statusEnd);
if (!start && !end) {
// بدون تاریخ: اگر special است کل ماه را استعلاجی فرض نکن — 0 (کاربر باید تاریخ بزند)
return 0;
}
const monthDays = getMonthDays(year, month) || 30;
const rangeStart = start || { y: year, m: month, d: 1 };
const rangeEnd = end || { y: year, m: month, d: monthDays };

// اگر بازه کاملاً خارج از این ماه باشد
// شروع بعد از پایان ماه یا پایان قبل از اول ماه
if (rangeStart.y > year || (rangeStart.y === year && rangeStart.m > month)) return 0;
if (rangeEnd.y < year || (rangeEnd.y === year && rangeEnd.m < month)) return 0;

let fromDay = 1;
let toDay = monthDays;
if (rangeStart.y === year && rangeStart.m === month) fromDay = Math.max(1, rangeStart.d);
if (rangeEnd.y === year && rangeEnd.m === month) toDay = Math.min(monthDays, rangeEnd.d);
// اگر شروع قبل از این ماه باشد fromDay=1؛ اگر پایان بعد از این ماه باشد toDay=monthDays
if (rangeStart.y < year || (rangeStart.y === year && rangeStart.m < month)) fromDay = 1;
if (rangeEnd.y > year || (rangeEnd.y === year && rangeEnd.m > month)) toDay = monthDays;

if (toDay < fromDay) return 0;
return (toDay - fromDay + 1);
}

function maxWorkDaysWithSpecial(emp, year, month) {
const monthDays = getMonthDays(year, month) || 30;
const baseMax = maxWorkDaysForEmployee(emp, year, month);
const specialDays = countSpecialDaysInMonth(emp, year, month);
return Math.max(0, Math.min(baseMax, monthDays - specialDays));
}

/**
 * اضافه‌کار / شب‌کاری / نوبت‌کاری یک ماه با «حقوق پایه» دلخواه.
 * دقیقاً همان فرمول runMonth است (تا معوقه با فیش ماه یکسان باشد).
 * workDays: کارکرد مؤثر ماه (پس از سقف‌ها).
 */
function parseHoursValue(v) {
if (v == null || v === '') return 0;
if (typeof v === 'number' && isFinite(v)) return v;
var s = String(v).trim().replace(/[۰-۹]/g, function(d) {
return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d);
});
if (!s) return 0;
// HH:MM or H:MM
var m = s.match(/^(\d{1,3})\s[:：]\s*(\d{1,2})$/);
if (m) {
var h = parseInt(m[1], 10) || 0;
var min = parseInt(m[2], 10) || 0;
return h + (min / 60);
}
var n = Number(s.replace(/,/g, ''));
return isFinite(n) ? n : 0;
}

function calcVariablePay(basicSalary, d, workDays) {
d = d || {};
const sv = data.settings || {};
const daily = (Number(basicSalary) || 0) / 30;
const otH = parseHoursValue(d.otHours);
const nightH = parseHoursValue(d.nightHours);
const otF = Number(sv.overtimeFactor);
const ntF = Number(sv.nightFactor);
const ot = Math.round((daily / 7.33) * otH * (isFinite(otF) && otF > 0 ? otF : 1.4));
const night = Math.round((daily / 7.33) * nightH * (isFinite(ntF) && ntF > 0 ? ntF : 1.35));
let shiftPct = 0;
const st = d.shiftType || 'none';
if (st === 'me') shiftPct = Number(sv.shiftMorningEvening) || 10;
else if (st === 'mn') shiftPct = Number(sv.shiftWithNight) || 22.5;
else if (st === 'all') shiftPct = Number(sv.shiftAllThree) || 15;
let shiftDays = Number(d.shiftDays);
if (!isFinite(shiftDays) || shiftDays < 0) shiftDays = 0;
if (shiftPct > 0 && shiftDays <= 0 && workDays > 0) shiftDays = workDays;
const shift = (shiftPct > 0 && shiftDays > 0) ? Math.round(daily * shiftDays * (shiftPct / 100)) : 0;
const safe = function(x) { return isFinite(x) ? x : 0; };
return { ot: safe(ot), night: safe(night), shift: safe(shift), total: safe(ot) + safe(night) + safe(shift), shiftType: st, shiftDays: shiftDays };
}

/** مابه‌التفاوت اضافه‌کار/شب‌کاری/نوبت‌کاری ماهِ (year, month) بین دو حقوق پایه — برای معوقه حکم */
function calcVariablePayDiff(emp, oldBasic, newBasic, year, month) {
const key = year + '-' + month;
const md = data.monthlyData && data.monthlyData[key];
const d = md && md[emp.code];
if (!d) return { ot: 0, night: 0, shift: 0, total: 0, found: false };
const monthDays = getMonthDays(year, month);
let workDays = Math.min(Number(d.workDays) || 0, maxWorkDaysForEmployee(emp, year, month), monthDays);
if (countSpecialDaysInMonth(emp, year, month) > 0) workDays = Math.min(workDays, maxWorkDaysWithSpecial(emp, year, month));
const a = calcVariablePay(oldBasic, d, workDays);
const b = calcVariablePay(newBasic, d, workDays);
return { ot: b.ot - a.ot, night: b.night - a.night, shift: b.shift - a.shift, total: b.total - a.total, found: true };
}

// تعداد ناهار پیشنهادی خودکار (qtyAuto) نباید ۲۲ ثابت بماند: اگر تردد ثبت شده، سقف = min(تردد، کارکرد خالص)
function _lunchAutoQty(d, name, qty, functionalDays) {
  try {
    if (!isLunchItemName(name) || !d || !d.qtyAuto) return qty;
    var bare = String(name || '').replace(/^تعداد\s+/, '').trim();
    var auto = d.qtyAuto[name] === true || d.qtyAuto[bare] === true || d.qtyAuto['تعداد ' + bare] === true;
    if (!auto) return qty;
    var pn = Number(d.punchDays || d.punch_days || 0);
    // (غیرفعال) مقدار ورود داده معتبر است؛ دستکاری نشود
  } catch (e) {}
  return qty;
}
function runMonth(year, month, opts) {
opts = opts || {};
const key = year + '-' + month;
const monthDays = getMonthDays(year, month);
if (!data.monthlyData[key]) return { ok: false, error: 'no_monthly_data' };
const workDayCaps = {};
const loanUpdates = [];
const s = data.settings;
const meta = data.monthlyData[key]._meta || {};
let functionalDays = Number(meta.functionalDays) || Number(s.defaultFunctionalDays) || 22;
if (functionalDays < 1) functionalDays = 22;
const results = [];
const empErrors = [];
getActiveEmployees().forEach(emp => {
try {
const d = data.monthlyData[key][emp.code] || { workDays: 30, leaveDays: 0, otHours: 0, nightHours: 0, shiftType: 'none', shiftDays: 0, vars: {}, qty: {} };
const contractType = emp.contractType || 'normal';
// سقف کارکرد با کسر روزهای استعلاجی/تعلیق همان ماه
const specialDaysMonth = countSpecialDaysInMonth(emp, year, month);
if (specialDaysMonth > 0 && d.workDays != null) {
const cap = maxWorkDaysWithSpecial(emp, year, month);
if (Number(d.workDays) > cap) { d.workDays = cap; if (data.monthlyData[key][emp.code] === d) workDayCaps[emp.code] = cap; }
}

// —— قرارداد روزمزد / ساعتی (جدا از عادی) ——
if (contractType === 'daily' || contractType === 'hourly') {
const units = Number(d.workDays) || 0; // تعداد روز یا ساعت از شیت ورود داده
const isDaily = contractType === 'daily';
const divisor = isDaily ? 30 : 192; // روزمزد ÷۳۰ | ساعتی ÷۱۹۲
const rate = isDaily ? (Number(emp.dailyRate) || 0) : (Number(emp.hourlyRate) || 0);

// مزایای ثابت از شیت مزایا (ماهانه) → سهم واحد (روز یا ساعت)
function monthlyAllow(id, namePart) {
const a = (data.allowances || []).find(x => x && (x.id === id || (x.name && x.name.indexOf(namePart) >= 0)));
return a ? (Number(a.amount) || 0) : 0;
}
let housingM = monthlyAllow('housing', 'مسکن');
let foodM = monthlyAllow('food', 'خواربار');
let childM = monthlyAllow('child', 'اولاد') * getEligibleChildrenCount(emp);
let maritalM = (emp.marital === 'married' || emp.marital === 'provider') ? monthlyAllow('marital', 'تأهل') : 0;
let seniorityM = 0;
if (yearsOfService(emp.hireDate, year, month) >= 1) {
const empSen = Number(emp.seniorityBase);
if (!isNaN(empSen) && empSen > 0) seniorityM = empSen;
else seniorityM = monthlyAllow('seniority', 'سنوات');
}

const unitHousing = housingM / divisor;
const unitFood = foodM / divisor;
const unitChild = childM / divisor;
const unitMarital = maritalM / divisor;
const unitSeniority = seniorityM / divisor;
const unitBenefits = unitHousing + unitFood + unitChild + unitMarital + unitSeniority;

// پایه واحد = نرخ یک روز/ساعت منهای جمع سهم مزایا
const unitBasic = rate - unitBenefits;

const basicAmount = Math.round(unitBasic * units);
const amtHousing = Math.round(unitHousing * units);
const amtFood = Math.round(unitFood * units);
const amtChild = Math.round(unitChild * units);
const amtMarital = Math.round(unitMarital * units);
const amtSeniority = Math.round(unitSeniority * units);
const rateTotal = Math.round(rate * units); // مزد روز/ساعت × تعداد

// فیش: حقوق پایه = (نرخ − سهم روزانه/ساعتی مزایا) × تعداد
// هر مزایا = (مبلغ ماهانه ÷ ۳۰ یا ۱۹۲) × تعداد
// جمع ناخالص = نرخ × تعداد (بدون اضافه‌کار و شب‌کاری)
const itemDetails = [];
if (amtHousing) itemDetails.push({ name: 'حق مسکن', amount: amtHousing });
if (amtFood) itemDetails.push({ name: 'بن خواربار', amount: amtFood });
if (amtChild) itemDetails.push({ name: 'حق اولاد', amount: amtChild });
if (amtMarital) itemDetails.push({ name: 'حق تأهل', amount: amtMarital });
if (amtSeniority) itemDetails.push({ name: 'پایه سنوات', amount: amtSeniority });

const gross = rateTotal;
const totalAllow = amtHousing + amtFood + amtChild + amtMarital + amtSeniority;

let insurance = 0, tax = 0;
if (emp.optInsNormal) {
// روزمزد: units=روز؛ ساعتی: نسبت به ۱۹۲ ساعت ماه
const wdForIns = contractType === 'hourly' ? (units / 192) * monthDays : units;
insurance = calcEmployeeInsurance(gross, wdForIns, monthDays, s.insEmployee);
}
if (emp.optTax10) tax = Math.round(gross * 0.10);

const loanKey = emp.code + '-' + key;
let loanDeduction = 0;
const alreadyDeducted = data.loanDeductedMonths[loanKey];
const hasActiveLoan = (Number(emp.loanRemaining) > 0 && Number(emp.monthlyLoan) > 0);
if (hasActiveLoan) {
if (!alreadyDeducted) loanDeduction = Math.min(emp.monthlyLoan, emp.loanRemaining);
else {
const prev = (data.payrolls[key] || []).find(r => r.code === emp.code);
loanDeduction = prev ? (prev.loanDeduction || 0) : Math.min(emp.monthlyLoan, emp.loanRemaining);
}
}
const net = gross - insurance - tax - loanDeduction;
const remainingLoanAfter = alreadyDeducted ? (emp.loanRemaining || 0) : Math.max(0, (emp.loanRemaining || 0) - loanDeduction);
results.push({
code: emp.code, fullName: emp.fullName, position: emp.position||'', unit: emp.unit||'',
workplace: emp.workplace||'', workDays: units, leaveDays: d.leaveDays||0,
basicAmount, otAmount: 0, nightAmount: 0, totalAllow, totalDeductions: 0, itemDetails,
gross, insurance, tax, loanDeduction, remainingLoan: remainingLoanAfter, net,
bankName: emp.bankName||'', accountNumber: emp.accountNumber||'', insuranceNo: emp.insuranceNo||'',
contractType: contractType, hideOtNight: true
});
return;
}

// —— قرارداد عادی ——
const maxAllowed = maxWorkDaysForEmployee(emp, year, month);
// کارکرد مؤثر = روز کارکرد شیت. absenceDays دوباره کم نشود (باگ ۹ روز).
let workDays = Math.min(Number(d.workDays) || 0, maxAllowed, monthDays);
const absDays = Math.max(0, Number(d.absenceDays) || 0);
// تناسب مزایا/پایه با تعداد روز همان ماه (جدول ماه‌ها: ۲۹/۳۰/۳۱) — نه همیشه ÷۳۰
const ratioBase = (monthDays > 0) ? (workDays / monthDays) : (workDays / 30);
const ratioFunc = functionalDays > 0 ? (workDays / functionalDays) : 0;
const basicAmount = Math.round(emp.basicSalary * (emp.basicFixed ? 1 : ratioBase)); // «ثابت» = مبلغ کامل بدون تناسب کارکرد
const daily = emp.basicSalary / 30; // مزد روزانه قانونی اضافه‌کار همچنان ÷۳۰
const vp = calcVariablePay(emp.basicSalary, d, workDays);
const otAmount = vp.ot;
const nightAmount = vp.night;
// کسر کار ساعتی: همیشه excess = max(0, کل کسر کار − سقف کسر ساعت)
// هر ساعت = جمع حکم ÷ ۱۹۰ ؛ مبلغ به totalDeductions اضافه و از خالص کم می‌شود
const decreeForShort = (typeof getDecreeEmpTotals === 'function' ? (getDecreeEmpTotals(emp.code).decreeSum || 0) : 0) || (Number(emp.basicSalary) || 0);
// سقف کسر (ساعت): ردیف ماهانه → تنظیمات (همه کلیدهای ممکن از جمله monthlyShortfallAllowanceHours)
var shortAllowH = 0;
try {
  if (d.shortfallAllowanceHours != null && d.shortfallAllowanceHours !== '') shortAllowH = Number(d.shortfallAllowanceHours);
  else if (d.absenceAllowanceHours != null && d.absenceAllowanceHours !== '') shortAllowH = Number(d.absenceAllowanceHours);
  else {
    var _stg = data.settings || {};
    var ss = _stg.shortfallSettings || {};
    var sAllow = null;
    if (ss.allowanceHours != null && ss.allowanceHours !== '') sAllow = ss.allowanceHours;
    else if (_stg.shortfallAllowanceHours != null && _stg.shortfallAllowanceHours !== '') sAllow = _stg.shortfallAllowanceHours;
    else if (_stg.shortfallHours != null && _stg.shortfallHours !== '') sAllow = _stg.shortfallHours;
    else if (_stg.monthlyShortfallAllowanceHours != null && _stg.monthlyShortfallAllowanceHours !== '') sAllow = _stg.monthlyShortfallAllowanceHours;
    try {
      var eg = String((emp && emp.group) || '').trim();
      var byG = ss.byGroup;
      if (eg && byG && byG[eg] != null && byG[eg] !== '') sAllow = byG[eg];
    } catch (eG) {}
    if (sAllow != null && sAllow !== '') shortAllowH = Number(sAllow);
  }
} catch (eSA) { shortAllowH = 0; }
if (!isFinite(shortAllowH) || shortAllowH < 0) shortAllowH = 0;
var totalAbsH = 0;
try {
  if (d.hourlyAbsenceHours != null && d.hourlyAbsenceHours !== '') totalAbsH = Number(d.hourlyAbsenceHours);
  else if (d.hourlyAbsenceMin != null && d.hourlyAbsenceMin !== '') totalAbsH = Number(d.hourlyAbsenceMin) / 60;
  else if (d.absenceHours != null && d.absenceHours !== '') totalAbsH = Number(d.absenceHours);
  else if (d.excessAbsenceHours != null && d.excessAbsenceHours !== '' && (d.shortfallAllowanceHours == null || d.shortfallAllowanceHours === '')) {
    // فقط excess ذخیره شده و سقف معلوم نیست → همان excess را کل در نظر نگیر؛ بدون سقف = excess
    totalAbsH = Number(d.excessAbsenceHours);
  }
} catch (eAH) { totalAbsH = 0; }
if (!isFinite(totalAbsH) || totalAbsH < 0) totalAbsH = 0;
// قاعده ساده و ثابت (حتی با یک روز تردد): کسر قابل اعمال = max(0, کل کسر کار − سقف)
var excessAbsH = Math.max(0, Math.round((totalAbsH - shortAllowH) * 100) / 100);
const shortfallDeduction = (excessAbsH > 0 && decreeForShort > 0)
? Math.round(excessAbsH * (decreeForShort / 190))
: 0;
const shiftAmount = vp.shift;
const st = vp.shiftType;
const shiftDays = vp.shiftDays;
let totalAllow = 0, totalDeductions = 0;
// حقوق پایه: تیک بیمه/مالیات از شیت آیتم‌های مزایا (مثل پایه سنوات)
var basicIns = true, basicTax = true;
try {
  var ba = (data.allowances || []).find(function(x) {
    if (!x) return false;
    var n = String(x.name || '').trim();
    return x.id === 'basic' || x.id === 'basicSalary' || n === 'حقوق پایه' || n.indexOf('حقوق پایه') === 0;
  });
  if (ba) { basicIns = ba.ins !== false; basicTax = ba.tax !== false; }
} catch (eBa) {}
let insBase = basicIns ? basicAmount : 0;
let taxBase = (basicTax ? basicAmount : 0) + otAmount + nightAmount + shiftAmount;
const itemDetails = [];
// کسر کار ساعتی → سایر کسورات (و خالص حقوق)
if (shortfallDeduction > 0) {
totalDeductions += shortfallDeduction;
}

data.allowances.filter(a => isActiveAllowance(a) && !a.fromEmployee).forEach(a => {
let raw = Number(a.amount)||0;
if (raw === 0) return;
if (a.id === 'seniority' || a.name.includes('سنوات')) {
// پایه سنوات: مبلغ از کارت کارمند؛ بیمه/مالیات از این آیتم؛ تناسب با روزهای ماه
if (yearsOfService(emp.hireDate, year, month) < 1) return;
const empSen = Number(emp.seniorityBase);
const baseAmt = (!isNaN(empSen) && empSen >= 0 && emp.seniorityBase !== undefined && emp.seniorityBase !== null && emp.seniorityBase !== '')
? empSen
: raw;
const val = Math.round(baseAmt * (emp.seniorityFixed ? 1 : ratioBase));
if (val === 0) return;
totalAllow += val;
itemDetails.push({ name: a.name, amount: val });
if (a.ins) insBase += val;
if (a.tax) taxBase += val;
return;
}
// حق تأهل، مسکن، خواربار، اولاد، ویژه، سرپرستی، ماندگاری و …
// این‌ها طبق قانون/عرف با غیبت باید کم شوند → همیشه × (کارکرد÷روزهای ماه)
// تیک «ثابت» فقط برای آیتم‌های غیر از این فهرست اعمال می‌شود
if (a.id === 'child' || (a.name && String(a.name).indexOf('اولاد') >= 0)) raw = getEligibleChildrenCount(emp) * (Number(a.amount) || 0);
if (a.id === 'marital' || (a.name && (/تأهل|تاهل/.test(String(a.name))))) {
  raw = (emp.marital === 'married' || emp.marital === 'provider') ? raw : 0;
}
var _an = String(a.name || '').replace(/\u200c/g, '');
function _forceRatioName(n) {
  n = String(n || '');
  return n.indexOf('اولاد') >= 0 || n.indexOf('تاهل') >= 0 || n.indexOf('تأهل') >= 0 ||
    n.indexOf('مسکن') >= 0 || n.indexOf('خواربار') >= 0 || n.indexOf('بن کارگر') >= 0 ||
    n.indexOf('حق ویژه') >= 0 || n.indexOf('ویژه') >= 0 || n.indexOf('سرپرست') >= 0 || n.indexOf('ماندگار') >= 0;
}
var forceWorkRatio = !!(a.id === 'child' || a.id === 'marital' || a.id === 'housing' || a.id === 'grocery' || a.id === 'bon' || _forceRatioName(_an));
// این مزایا همیشه با کارکرد تناسب می‌گیرند (تیک ثابت نادیده)
var useFull = false;
if (a.isFixed && !forceWorkRatio) useFull = true;
const val = Math.round(raw * (useFull ? 1 : ratioBase));
if (val === 0) return;
totalAllow += val;
itemDetails.push({ name: a.name, amount: val, qty: useFull ? null : workDays });
if (a.ins) insBase += val;
if (a.tax) taxBase += val;
});

(emp.customItems || []).forEach(ci => {
if (!ci.name) return;
// مدت آیتم: همیشه / یک ماه / … — خارج از بازه محاسبه نشود
if (!isCustomItemActive(ci, year, month)) return;
// —— فیلتر سخت: معوقه حکم و بیمه تکمیلی ناخواسته وارد فیش نشوند ——
try {
  var _ciN = String(ci.name || '').replace(/\u200c/g, ' ').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim();
  // معوقه حکم / معوقه اضافه‌کار حکم — فقط با فلگ صریح settings/data
  if (_ciN.indexOf('معوقه حکم') >= 0 || _ciN.indexOf('معوقه اضافه') >= 0 || /^معوقه\s*حکم/.test(_ciN) || /^معوقه\s*اضافه/.test(_ciN)) {
    var _wantArr = !!(data && (data._applyDecreeArrears === true || (data.settings && data.settings.applyDecreeArrears === true)));
    if (!_wantArr) return;
  }
  // کسر بیمه تکمیلی: فقط اگر روی کارت/خانواده واقعاً علامت خورده
  if (/بیمه\s*تکمیلی/.test(_ciN) && (!!ci.isDeduction || /^کسر/.test(_ciN) || /کسر/.test(_ciN))) {
    var _hasSupp = !!(emp.suppInsurance || emp.suppInsuranceDeduct || (Number(emp.suppInsuranceDeductCount) > 0) || emp.bimeTakmili || emp.supplementaryInsurance);
    if (!_hasSupp && Array.isArray(emp.family)) {
      _hasSupp = emp.family.some(function (f) {
        return f && (f.suppInsurance || f.bimeTakmili || f.supplementary || f.supplementaryInsurance);
      });
    }
    if (!_hasSupp) return;
  }
} catch (eSkipCi) {}
let flags = findAllowanceFlags(ci.name);
const asDeduction = !!ci.isDeduction || isNameDeductionItem(ci.name);
const asArrears = isNameArrearsItem(ci.name);
// معوقه: مشمول بیمه و مالیات نیست
if (asArrears) flags = { ins: false, tax: false };
let val = 0;
let qtyUsed = null;
let amt = Number(ci.amount) || 0;
// مبلغ قدیمی ناهار ۵۷٬۰۰۰٬۰۰۰ → مبلغ جدید ۵۱٬۰۰۰٬۰۰۰
if (isLunchItemName(ci.name) && amt === 57000000) amt = 51000000;
// فرمول اختیاری روی آیتم (مثلاً: basicSalary0.1 یا workDays50000)
if (ci.formula && String(ci.formula).trim()) {
const fVal = evalSimpleFormula(ci.formula, {
basicSalary: Number(emp.basicSalary) || 0,
workDays: workDays,
leaveDays: Number(d.leaveDays) || 0,
hourlyLeave: Number(d.hourlyLeave) || 0,
missionDays: Number(d.missionDays) || 0,
missionHours: Number(d.missionHours) || 0,
otHours: Number(d.otHours) || 0,
nightHours: Number(d.nightHours) || 0,
shiftDays: Number(d.shiftDays) || 0,
amount: amt,
children: getEligibleChildrenCount(emp),
dailyRate: Number(emp.dailyRate) || 0,
hourlyRate: Number(emp.hourlyRate) || 0,
functionalDays: functionalDays,
seniorityBase: Number(emp.seniorityBase) || 0
});
if (fVal != null) {
val = Math.round(Math.abs(fVal));
// continue to push below via a flag
if (val > 0) {
if (asDeduction) {
totalDeductions += val;
itemDetails.push({ name: ci.name, amount: val, isDeduction: true, formula: true });
} else {
totalAllow += val;
itemDetails.push({ name: ci.name, amount: val, formula: true });
if (flags.ins) insBase += val;
if (flags.tax) taxBase += val;
}
return;
}
}
}
if (ci.entryType === 'quantity') {
let qty = 0;
function _normQKey(s) {
  return String(s || '').replace(/[\u200c\u200d\u200e\u200f\u00a0]/g, ' ').replace(/^تعداد\s+/, '').replace(/\s+/g, ' ').trim();
}
if (d.qty && typeof d.qty === 'object') {
  if (d.qty[ci.name] !== undefined && d.qty[ci.name] !== '') qty = Number(d.qty[ci.name]);
  if (!(qty > 0)) {
    const bare = _normQKey(ci.name);
    Object.keys(d.qty).forEach(function(k) {
      const kb = _normQKey(k);
      if (k === ci.name || kb === bare || k === ('تعداد ' + bare) || kb === String(ci.name || '').trim())
        qty = Number(d.qty[k]);
    });
  }
  // ناهار: صریحاً از ستون ورود داده (حتی اگر نام کمی فرق دارد)
  if (!(qty > 0) && /ناهار|نهار|غذا|خوراک/.test(String(ci.name || ''))) {
    Object.keys(d.qty).forEach(function(k) {
      if (/ناهار|نهار|اهاری/.test(String(k)) && /کمک|حق|ناهار|نهار/.test(String(k))) {
        var qn = Number(d.qty[k]);
        if (qn > 0) qty = qn;
      }
    });
    // اگر چند کلید ناهار بود، «کمک هزینه ناهاری» اولویت دارد
    Object.keys(d.qty).forEach(function(k) {
      if (/کمک\s*هزینه\s*ناه/.test(String(k).replace(/ی/g,'ی')) || String(k).indexOf('کمک هزینه ناهاری') >= 0) {
        var qn2 = Number(d.qty[k]);
        if (qn2 > 0) qty = qn2;
      }
    });
  }
}
if (!isFinite(qty) || qty < 0) qty = 0;
qty = _lunchAutoQty(d, ci.name, qty, functionalDays);
// فقط اگر ورود داده خالی بود از کارکرد/تردد — هرگز functionalDays (۲۲) را جای ناهار نگذار
if (!(qty > 0) && (typeof isLunchItemName === 'function' ? isLunchItemName(ci.name) : /ناهار|غذا|خوراک|غذایی/.test(String(ci.name || '')))) {
  var pN = Number(d.punchDays || d.punch_days || 0);
  if (!(pN > 0) && d.vars) {
    Object.keys(d.vars).forEach(function(vk) {
      if (/punch|تردد/i.test(String(vk))) pN = Math.max(pN, Number(d.vars[vk]) || 0);
    });
  }
  // ترجیح: اگر qty با کلید ناهار در d.qty هست همان؛ وگرنه punchDays نه workDays ماه (۳۰)
  if (pN > 0) qty = pN;
}
const isSuppIns = /بیمه\s*تکمیلی/.test(String(ci.name || ''));
if (isSuppIns) {
let unit = getSuppInsurancePerPerson() || amt;
if (!(unit > 0) && amt > 0) unit = amt;
if (!(qty > 0)) qty = getEmpSuppInsuranceCount(emp);
qtyUsed = qty;
if (qty > 0 && unit > 0) {
val = Math.round(qty * unit);
}
} else {
qtyUsed = qty;
if (qty > 0) {
val = Math.round(qty * amt);
} else if ((asDeduction || asArrears) && amt > 0) {
// کسر/کسورات/معوقه: اگر تعداد وارد نشده، خود مبلغ آیتم ملاک است
val = Math.round(amt);
qtyUsed = null;
}
}
} else if (ci.entryType === 'qty_flat') {
// تعداد خالص: مبلغ × (تعداد مؤثر ÷ کارکرد خالص)
let qty = 0;
function _normQKey2(s) {
  return String(s || '').replace(/[\u200c\u200d\u200e\u200f\u00a0]/g, ' ').replace(/^تعداد\s+/, '').replace(/\s+/g, ' ').trim();
}
if (d.qty && typeof d.qty === 'object') {
  if (d.qty[ci.name] !== undefined && d.qty[ci.name] !== '') qty = Number(d.qty[ci.name]);
  if (!(qty > 0)) {
    const bare = _normQKey2(ci.name);
    Object.keys(d.qty).forEach(function(k) {
      const kb = _normQKey2(k);
      if (k === ci.name || kb === bare || k === ('تعداد ' + bare))
        qty = Number(d.qty[k]);
    });
  }
  if (!(qty > 0) && /ناهار|نهار|غذا/.test(String(ci.name || ''))) {
    Object.keys(d.qty).forEach(function(k) {
      if (String(k).indexOf('کمک هزینه ناهاری') >= 0 || /کمک.*ناه/.test(String(k))) {
        var qn = Number(d.qty[k]);
        if (qn > 0) qty = qn;
      }
    });
  }
}
if (!isFinite(qty) || qty < 0) qty = 0;
qty = _lunchAutoQty(d, ci.name, qty, functionalDays);
const netDed = Math.max(0, Number(d.netDeductionDays != null ? d.netDeductionDays : d.absenceDays) || 0);
const _isLunchFlat = /ناهار|نهار|غذا|خوراک/.test(String(ci.name || ''));
if (!(qty > 0)) {
// پایه = کارکرد خالص؛ برای ناهار هرگز از functionalDays (۲۲) استفاده نکن
if (!_isLunchFlat && functionalDays > 0) qty = Math.max(0, functionalDays - netDed);
else {
var pNL = Number(d.punchDays || d.punch_days || 0);
if (!(pNL > 0) && d.vars) {
Object.keys(d.vars).forEach(function(vk) {
if (/punch|تردد/i.test(String(vk))) pNL = Math.max(pNL, Number(d.vars[vk]) || 0);
});
}
if ((typeof isLunchItemName === 'function' ? isLunchItemName(ci.name) : /ناهار|غذا|خوراک|غذایی/.test(String(ci.name||''))) && pNL > 0) qty = Math.max(0, pNL - netDed);
else if (workDays > 0) qty = workDays; // workDays از قبل با غیبت کم شده
else if (pNL > 0) qty = Math.max(0, pNL - netDed);
}
}
qtyUsed = qty;
if (functionalDays > 0 && amt > 0 && qty > 0) {
const effectiveQty = Math.min(qty, functionalDays);
val = Math.round(amt * (effectiveQty / functionalDays));
} else if ((asDeduction || asArrears) && amt > 0) {
val = Math.round(amt);
qtyUsed = null;
} else {
val = 0;
}
} else {
// بر اساس کارکرد
var _cn = String(ci.name || '').replace(/\u200c/g, '');
var forceCiRatio = _cn.indexOf('اولاد') >= 0 || _cn.indexOf('تاهل') >= 0 || _cn.indexOf('تأهل') >= 0 ||
  _cn.indexOf('مسکن') >= 0 || _cn.indexOf('خواربار') >= 0 || _cn.indexOf('بن کارگر') >= 0 ||
  _cn.indexOf('حق ویژه') >= 0 || _cn.indexOf('ویژه') >= 0 || _cn.indexOf('سرپرست') >= 0 || _cn.indexOf('ماندگار') >= 0;
if (asDeduction || asArrears) {
val = Math.round(amt);
} else if (ci.isFixed && !forceCiRatio) {
val = Math.round(amt);
} else {
val = Math.round(amt * ratioBase);
}
}
if (val <= 0 && amt > 0 && !asDeduction && !asArrears) {
  // مبلغ روی کارت هست ولی تعداد/کارکرد صفر بوده — فقط برای آیتم‌های غیرتعدادی و غیرناهار/غیرمأموریت
  var _isLunchCi = (typeof isLunchItemName === 'function') ? isLunchItemName(ci.name) : /ناهار|نهار|غذا|خوراک/.test(String(ci.name || ''));
  var _etForce = String(ci.entryType || '');
  var _isQtyType = (_etForce === 'quantity' || _etForce === 'qty_flat' || _etForce === 'qty');
  var _nmForce = String(ci.name || '').replace(/\u200c/g, '');
  var _isMission = (/ماموریت|مأموریت/.test(_nmForce) && /روزانه|ساعت/.test(_nmForce));
  if (!_isLunchCi && !_isQtyType && !_isMission) val = Math.round(amt);
}
if (val <= 0) return;
if (asDeduction) {
totalDeductions += val;
itemDetails.push({ name: ci.name, amount: val, isDeduction: true, qty: qtyUsed });
} else {
totalAllow += val;
itemDetails.push({ name: ci.name, amount: val, qty: qtyUsed });
if (flags.ins) insBase += val;
if (flags.tax) taxBase += val;
}
});

// کسر بیمه تکمیلی از اعضای خانواده
(function () {
var cnt = getEmpSuppInsuranceCount(emp);
// اگر آیتم بیمه تکمیلی روی کارت هست ولی در این ماه غیرفعال/خارج از مدت است، کسر نشود
var _sI = (emp.customItems || []).filter(function (ci) { return ci && /بیمه\s*تکمیلی/.test(String(ci.name || '')); });
if (_sI.length && !_sI.some(function (ci) { return isCustomItemActive(ci, year, month); })) cnt = 0;
var unit = getSuppInsurancePerPerson();
if (!(unit > 0)) {
(emp.customItems || []).forEach(function (ci) {
if (ci && /بیمه\sتکمیلی/.test(String(ci.name || '')) && Number(ci.amount) > 0) unit = Number(ci.amount);
});
}
// حذف ردیف‌های صفر/ناقص قبلی بیمه تکمیلی
for (var ii = itemDetails.length - 1; ii >= 0; ii--) {
var it = itemDetails[ii];
if (it && /بیمه\sتکمیلی/.test(String(it.name || ''))) {
if (it.isDeduction && Number(it.amount) > 0 && !(cnt > 0 && unit > 0)) {
// نگه دار اگر مبلغ معتبر دارد و شمارنده نداریم
} else if (!(Number(it.amount) > 0) || (cnt > 0 && unit > 0)) {
if (it.isDeduction) totalDeductions -= Number(it.amount) || 0;
else totalAllow -= Number(it.amount) || 0;
itemDetails.splice(ii, 1);
}
}
}
var still = itemDetails.some(function (it) { return it && /بیمه\s*تکمیلی/.test(String(it.name || '')) && Number(it.amount) > 0; });
if (still) return;
if (cnt > 0 && unit > 0) {
var val = Math.round(cnt * unit);
totalDeductions += val;
itemDetails.push({ name: 'کسر بیمه تکمیلی', amount: val, isDeduction: true, qty: cnt });
}
})();

if (shiftAmount > 0) {
const shiftLabels = { me: 'نوبت‌کاری صبح و عصر', mn: 'نوبت‌کاری صبح/عصر و شب', all: 'نوبت‌کاری سه‌نوبته' };
itemDetails.push({ name: shiftLabels[st] || 'نوبت‌کاری', amount: shiftAmount });
// نوبت‌کاری معمولاً مشمول بیمه و مالیات است
insBase += shiftAmount;
}
// آیتم‌های کارت با مبلغ>0 که در فیش نیامده‌اند + هدرهای حکم
try {
  function _normN(s) {
    return String(s || '').replace(/\u200c/g,'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,' ').trim();
  }
  function _parseAmt(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'number' && isFinite(v)) return v;
    var n = Number(String(v).replace(/,/g, '').replace(/[۰-۹]/g, function(d) {
      return '0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(d)];
    }).trim());
    return isFinite(n) ? n : 0;
  }
  var _have = {};
  (itemDetails || []).forEach(function(it) {
    if (it && it.name) _have[_normN(it.name)] = 1;
  });
  // 1) همه customItems کارت با مبلغ
  (emp.customItems || []).forEach(function(ci) {
    if (!ci || !ci.name) return;
    if (ci.enabled === false || ci.enabled === 0) return;
    var hnm = _normN(ci.name);
    if (!hnm || _have[hnm]) return;
    if (/ناهار|نهار|غذا|خوراک/.test(hnm)) return;
    // آیتم تعدادی یا مأموریت روزانه/ساعتی نباید بدون qty به فیش برود (نرخ واحد روی کارت است)
    var _etFb = String(ci.entryType || '');
    if (_etFb === 'quantity' || _etFb === 'qty_flat' || _etFb === 'qty') return;
    if ((/ماموریت|مأموریت/.test(hnm)) && (/روزانه|ساعت/.test(hnm))) return;
    var amt = _parseAmt(ci.amount);
    if (!(amt > 0)) return;
    itemDetails.push({ name: ci.name, amount: Math.round(amt) });
    totalAllow += Math.round(amt);
    try {
      var flags = findAllowanceFlags(ci.name);
      if (flags && flags.ins) insBase += Math.round(amt);
      if (flags && flags.tax) taxBase += Math.round(amt);
    } catch (eF) {}
    _have[hnm] = 1;
  });
  // 2) هدرهای حکم با مبلغ>0
  var _hdrs = ensureDecreeHeaders();
  var _dvals = (data.decreeValues && (data.decreeValues[emp.code] || data.decreeValues[String(emp.code)])) || {};
  _hdrs.forEach(function(h) {
    if (!h || h.subjectDecree === false) return;
    var hnm = _normN(h.name || h.id);
    if (!hnm || _have[hnm]) return;
    var amt = _parseAmt(_dvals[h.id]);
    if (!(amt > 0)) {
      (emp.customItems || []).forEach(function(ci) {
        if (!ci || !ci.name) return;
        var cn = _normN(ci.name);
        if (cn === hnm || cn.indexOf(hnm) >= 0 || hnm.indexOf(cn) >= 0) {
          var ca = _parseAmt(ci.amount);
          if (ca > 0) amt = ca;
        }
      });
    }
    if (!(amt > 0)) return;
    itemDetails.push({ name: h.name || hnm, amount: Math.round(amt) });
    totalAllow += Math.round(amt);
    try {
      var flags2 = findAllowanceFlags(h.name || hnm);
      if (flags2 && flags2.ins) insBase += Math.round(amt);
      if (flags2 && flags2.tax) taxBase += Math.round(amt);
    } catch (eF2) {}
    _have[hnm] = 1;
  });
} catch (eHdrItems) {}
const _fin = function(x) { var n = Number(x); return isFinite(n) ? n : 0; };
const gross = _fin(basicAmount) + _fin(otAmount) + _fin(nightAmount) + _fin(shiftAmount) + _fin(totalAllow);
let insurance = 0, tax = 0;
const exempt = emp.exemption || 'none';
if (exempt !== 'insurance' && exempt !== 'both') {
insurance = calcEmployeeInsurance(insBase, workDays, monthDays, s.insEmployee);
}
let taxable = 0;
if (exempt !== 'tax' && exempt !== 'both') {
taxable = Math.max(0, taxBase - insurance);
const tp = Number(emp.taxPercent);
const taxMode = (data.settings.taxMode === 'monthly') ? 'monthly' : 'cumulative';
if (taxMode === 'cumulative') {
// تجمعی: مالیات متعلقه تا این ماه − جمع مالیات ماه‌های قبل
const prev = getYtdTaxInfo(emp.code, year, month);
const ytdTaxable = prev.taxable + taxable;
const monthsCount = Math.max(1, prev.monthCount + 1);
const annualized = ytdTaxable * (12 / monthsCount);
let taxYtdDue = calcIncomeTaxAnnual(annualized);
taxYtdDue = Math.round(taxYtdDue * (monthsCount / 12));
if (tp === 50) taxYtdDue = Math.round(taxYtdDue * 0.5);
tax = Math.max(0, taxYtdDue - prev.withheld);
} else {
tax = calcIncomeTax(taxable);
if (tp === 50) tax = Math.round(tax * 0.5);
}
}

const loanKey = emp.code + '-' + key;
let loanDeduction = 0;
const alreadyDeducted = data.loanDeductedMonths[loanKey];
const hasActiveLoan = (Number(emp.loanRemaining) > 0 && Number(emp.monthlyLoan) > 0);
if (hasActiveLoan) {
if (!alreadyDeducted) {
loanDeduction = Math.min(emp.monthlyLoan, emp.loanRemaining);
} else {
// همین ماه قبلاً کسر شده — همان مبلغ را نمایش بده بدون کسر دوباره از مانده
const prev = (data.payrolls[key] || []).find(r => r.code === emp.code);
loanDeduction = prev ? (prev.loanDeduction || 0) : Math.min(emp.monthlyLoan, emp.loanRemaining);
}
} else {
// وام حذف یا صفر شده — هیچ کسری اعمال نشود (حتی اگر قبلاً محاسبه شده بود)
loanDeduction = 0;
}

const net = _fin(gross) - _fin(insurance) - _fin(tax) - _fin(loanDeduction) - _fin(totalDeductions);
const remainingLoanAfter = alreadyDeducted
? (emp.loanRemaining || 0)
: Math.max(0, (emp.loanRemaining || 0) - loanDeduction);

results.push({
code: emp.code, fullName: emp.fullName, position: emp.position||'', unit: emp.unit||'',
workplace: emp.workplace||'', workDays, leaveDays: d.leaveDays||0, absenceDays: absDays || 0, monthDays: monthDays, ratioBase: Math.round(ratioBase * 10000) / 10000,
basicAmount, otAmount, nightAmount, shiftAmount, shiftType: st, shiftDays: shiftDays, totalAllow, totalDeductions, itemDetails,
hourlyAbsenceHours: totalAbsH, shortfallAllowanceHours: shortAllowH, excessAbsenceHours: excessAbsH, shortfallDeduction: shortfallDeduction,
gross, insurance, tax, taxable, taxBase, loanDeduction, remainingLoan: remainingLoanAfter, net,
bankName: emp.bankName||'', accountNumber: emp.accountNumber||'', insuranceNo: emp.insuranceNo||'',
taxPercent: Number(emp.taxPercent) || 100, exemption: exempt
});
} catch (eEmp) {
try { empErrors.push({ code: emp && emp.code, message: String(eEmp && eEmp.message || eEmp) }); } catch (eE2) {}
try { console.log(JSON.stringify({ event: 'payroll_emp_error', code: emp && emp.code, message: String(eEmp && eEmp.message || eEmp) })); } catch (eL) {}
}
});

if (!opts.skipLoanSE) {
results.forEach(r => {
const emp = data.employees.find(e => e.code === r.code);
if (!emp) return;
const loanKey = emp.code + '-' + key;
if (!data.loanDeductedMonths[loanKey] && r.loanDeduction > 0) {
emp.loanRemaining = Math.max(0, (emp.loanRemaining||0) - r.loanDeduction);
emp.loanLocked = true;
data.loanDeductedMonths[loanKey] = true;
loanUpdates.push({ code: emp.code, loanRemaining: emp.loanRemaining, loanLocked: true, loanKey: loanKey });
}
});
}
results.forEach(function (r) { r.calcVer = '2026-11-27-a'; });
applyTransferredAdjustmentsToResults(key, results);
data.payrolls[key] = results;
return { ok: true, results: results, loanUpdates: loanUpdates, workDayCaps: workDayCaps, empErrors: empErrors, calcVer: '2026-11-30-motor' };
}

function runEid(year, minDaily, leaveCeilingVal, includeSpecialDays) {
const results = [];
getActiveEmployees().forEach(function(emp) {
let wl = getYearWorkAndLeave(emp, year, leaveCeilingVal);
// اگر استعلاجی/تعلیق و کاربر گفته کسر شود: فقط روزهای همپوشان با سال از کارکرد کسر شود
// مرخصی منفی همچنان حفظ و کسر می‌شود
if (isSpecialStatus(emp) && !includeSpecialDays) {
let deduct = 0;
for (let mm = 1; mm <= 12; mm++) {
deduct += countSpecialDaysInMonth(emp, year, mm);
}
const newWork = Math.max(0, (wl.workDays || 0) - deduct);
const leaveUsed = wl.leaveUsed || 0;
// استحقاقی متناسب با کارکرد جدید، ولی مرخصی استفاده‌شده حفظ می‌شود
const annualDaysSp = getAnnualLeaveDaysFromPolicy(emp);
const entitledNew = Math.round((newWork / 365) * annualDaysSp * 10) / 10;
const remainingNew = Math.round((entitledNew - leaveUsed) * 10) / 10;
// قابل پرداخت: می‌تواند منفی باشد (بدهی مرخصی)
let payableNew = remainingNew;
const ceil = leaveCeilingVal;
if (payableNew > ceil) payableNew = ceil;
// منفی را صفر نکن — باید کسر شود
wl = {
workDays: newWork,
leaveUsed: leaveUsed,
entitledLeave: entitledNew,
remainingLeave: remainingNew,
payableLeave: payableNew,
effectiveDays: newWork
};
}

const tots = getDecreeEmpTotals(emp.code);
const eidSubjectSum = tots.eidSum;
const decreeSum = tots.decreeSum;
// مزد روزانه عیدی/سنوات از مشمول عیدی
const dailyEid = eidSubjectSum > 0 ? (eidSubjectSum / 30) : ((Number(emp.basicSalary) || 0) / 30);
const eidGross = calcEidAmount(dailyEid, wl.effectiveDays, minDaily);
const eidTax = calcEidTax(eidGross);
const eidNet = eidGross - eidTax;
const severance = calcSeveranceAmount(dailyEid, wl.effectiveDays);
// مبلغ مرخصی از جمع حکم ÷ ۳۰ × روز قابل پرداخت (مثبت یا منفی)
const leaveDaily = decreeSum > 0 ? (decreeSum / 30) : ((Number(emp.basicSalary) || 0) / 30);
const leavePay = calcLeavePayAmount(decreeSum, emp.basicSalary, wl.payableLeave);
let totalPay = eidNet + severance + leavePay;
let annualTaxAdj = 0;
let annualTaxAdjTitle = '';
if (data.eidTaxAdjustments && data.eidTaxAdjustments[year] && data.eidTaxAdjustments[year][String(emp.code)]) {
const adj = data.eidTaxAdjustments[year][String(emp.code)];
annualTaxAdj = Number(adj.netAdj) || 0;
annualTaxAdjTitle = adj.title || ('اصلاح مالیات سالانه (تسویه وسط سال) ' + year);
totalPay = Math.round(totalPay + annualTaxAdj);
}
results.push({
code: emp.code,
fullName: emp.fullName,
hireDate: emp.hireDate || '',
workDays: Math.round(wl.workDays * 10) / 10,
leaveUsed: Math.round(wl.leaveUsed * 10) / 10,
entitledLeave: Math.round(wl.entitledLeave * 10) / 10,
remainingLeave: Math.round(wl.remainingLeave * 10) / 10,
payableLeave: Math.round(wl.payableLeave * 10) / 10,
leaveCeiling: leaveCeilingVal,
dailyWage: Math.round(dailyEid),
leaveDailyWage: Math.round(leaveDaily),
eidSubjectSum: eidSubjectSum,
decreeSum: decreeSum,
eidGross: eidGross,
eidTax: eidTax,
eidNet: eidNet,
severance: severance,
leavePay: leavePay,
totalPay: totalPay,
totalPayBase: eidNet + severance + leavePay,
annualTaxAdj: annualTaxAdj,
annualTaxAdjTitle: annualTaxAdjTitle,
specialStatus: isSpecialStatus(emp) ? emp.status : '',
statusStart: emp.statusStart || '',
statusEnd: emp.statusEnd || '',
includeSpecialDays: isSpecialStatus(emp) ? includeSpecialDays : null
});
});
return results;
}

function runAnnualTax(year, until, selected) {
const selectedSet = {};
selected.forEach(function(c) { selectedSet[String(c)] = true; });
const byCode = {};

for (let m = 1; m <= until; m++) {
const rows = data.payrolls[year + '-' + m] || [];
rows.forEach(function(r) {
if (!r || !r.code) return;
const code = String(r.code);
if (!selectedSet[code]) return;
if (!byCode[code]) {
byCode[code] = {
code: r.code,
fullName: r.fullName || '',
months: 0,
totalTaxable: 0,
totalTaxWithheld: 0,
taxPercent: Number(r.taxPercent) || 100,
exemption: r.exemption || 'none'
};
}
byCode[code].months += 1;
byCode[code].totalTaxable += estimateTaxableFromPayrollRow(r);
byCode[code].totalTaxWithheld += Number(r.tax) || 0;
if (r.taxPercent != null) byCode[code].taxPercent = Number(r.taxPercent) || 100;
if (r.exemption) byCode[code].exemption = r.exemption;
});
}

(data.employees || []).forEach(function(emp) {
const c = String(emp.code);
if (byCode[c]) {
byCode[c].fullName = emp.fullName || byCode[c].fullName;
byCode[c].taxPercent = Number(emp.taxPercent) || byCode[c].taxPercent || 100;
byCode[c].exemption = emp.exemption || byCode[c].exemption || 'none';
}
});

const results = Object.keys(byCode).map(function(code) {
const row = byCode[code];
let dueTax = 0;
if (row.exemption !== 'tax' && row.exemption !== 'both') {
const mc = Math.max(1, row.months);
// تا ماه انتخابی: سالیانه‌سازی سپس سهم همان تعداد ماه
const annualized = row.totalTaxable * (12 / mc);
dueTax = calcIncomeTaxAnnual(annualized);
dueTax = Math.round(dueTax * (mc / 12));
if (Number(row.taxPercent) === 50) dueTax = Math.round(dueTax * 0.5);
}
const diff = Math.round(dueTax - row.totalTaxWithheld);
let status = 'تسویه';
if (diff > 0) status = 'بدهکار (کسری)';
else if (diff < 0) status = 'بستانکار (اضافه پرداخت)';
return {
code: row.code,
fullName: row.fullName,
months: row.months,
totalTaxable: Math.round(row.totalTaxable),
totalTaxWithheld: Math.round(row.totalTaxWithheld),
annualTax: dueTax,
diff: diff,
status: status,
year: year,
untilMonth: until
};
}).sort(function(a, b) {
return String(a.code).localeCompare(String(b.code), 'fa');
});
return results;
}

let bonusItemNames = [];
function calcBonusBaseForEmp(emp, baseType) {
if (baseType === 'basic') return Number(emp.basicSalary) || 0;
const tots = typeof getDecreeEmpTotals === 'function' ? getDecreeEmpTotals(emp.code) : { decreeSum: 0, eidSum: 0 };
if (baseType === 'eidSubject') return tots.eidSum || 0;
if (baseType === 'decree') return tots.decreeSum || Number(emp.basicSalary) || 0;
if (baseType === 'items') {
const names = bonusItemNames;
let sum = 0;
if (names.indexOf('basic') >= 0) sum += Number(emp.basicSalary) || 0;
const allowMap = {};
(data.allowances || []).forEach(function(a) { if (a && a.name) allowMap[a.name] = Number(a.amount) || 0; });
// custom per employee
const customs = emp.customItems || emp.customs || [];
names.forEach(function(n) {
if (n === 'basic') return;
// from decree values if available
if (data.decreeValues && data.decreeValues[emp.code] && data.decreeValues[emp.code][n] != null) {
sum += Number(data.decreeValues[emp.code][n]) || 0;
} else if (allowMap[n] != null) {
sum += allowMap[n];
}
});
return sum;
}
return tots.decreeSum || 0;
}
function bonusBases(emps, baseType, names) {
bonusItemNames = Array.isArray(names) ? names : [];
const bases = {};
emps.forEach(function(emp) { bases[emp.code] = calcBonusBaseForEmp(emp, baseType); });
return bases;
}
function bonusRows(rows) {
return rows.map(function(r) {
const gross = r.eligible ? Math.round((Number(r.base) || 0) * (Number(r.pct) || 0) / 100) : 0;
const tax = r.eligible ? calcIncomeTaxWithBrackets(gross) : 0;
return { code: r.code, gross: gross, tax: tax, net: gross - tax };
});
}

function decreeAmounts(year, selectedNames) {
const selectedSet = {};
selectedNames.forEach(function(n) { selectedSet[n] = true; });
const month = 12;
const entries = [];

getActiveEmployees().forEach(function(emp) {

if (selectedSet['حقوق پایه']) {
entries.push({ code: emp.code, name: 'حقوق پایه', amount: Number(emp.basicSalary) || 0 });
}

(data.allowances || []).forEach(function(a) {
if (!a || !a.name) return;
const n = String(a.name).trim();
if (!selectedSet[n]) return;
if (isDeductionOrArrearsItem({ name: n })) return;
let amt = Number(a.amount) || 0;
if (a.id === 'child' || n.indexOf('اولاد') >= 0) {
amt = getEligibleChildrenCount(emp) * (Number(a.amount) || 0);
}
if (a.id === 'marital' || n.indexOf('تأهل') >= 0 || n.indexOf('تاهل') >= 0) {
amt = (emp.marital === 'married' || emp.marital === 'provider') ? (Number(a.amount) || 0) : 0;
}
if (a.id === 'seniority' || n.indexOf('سنوات') >= 0) {
if (yearsOfService(emp.hireDate, year, month) < 1) amt = 0;
else {
const empSen = Number(emp.seniorityBase);
if (!isNaN(empSen) && emp.seniorityBase !== undefined && emp.seniorityBase !== null && emp.seniorityBase !== '')
amt = empSen;
else amt = Number(a.amount) || 0;
}
}
entries.push({ code: emp.code, name: n, amount: amt });
});

(emp.customItems || []).forEach(function(ci) {
if (!ci || !ci.name) return;
if (isDeductionOrArrearsItem(ci)) return;
const n = String(ci.name).trim();
if (!selectedSet[n]) return;
entries.push({ code: emp.code, name: n, amount: Number(ci.amount) || 0 });
});
});
return entries;
}

return { runMonth: runMonth, calcVariablePayDiff: calcVariablePayDiff, runEid: runEid, runAnnualTax: runAnnualTax, bonusBases: bonusBases, bonusRows: bonusRows, decreeAmounts: decreeAmounts };
}
