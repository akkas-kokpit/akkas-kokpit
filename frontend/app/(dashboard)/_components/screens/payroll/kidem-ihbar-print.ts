import { formatAmount, type SeveranceSlip } from "@/lib/payroll";

/**
 * Kıdem / İhbar Tazminatı Bordrosu (DİA PER1030A): fişte işaretli her tazminat için
 * bir sayfa. İşveren bilgileri kişinin SGK işyerinden gelir. Yeni pencerede yazdırılır.
 */

const esc = (text: string | null | undefined) => (text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tr = (iso: string | null) => (iso ? iso.split("-").reverse().join(".") : "");
const amount = (value: string) => formatAmount(value);

function line(label: string, value: string) {
  return `<tr><td class="l">${esc(label)}</td><td class="c">:</td><td>${value}</td></tr>`;
}

function page(slip: SeveranceSlip, kind: "severance" | "notice") {
  const isSeverance = kind === "severance";
  const title = isSeverance ? "KIDEM TAZMİNATI BORDROSU" : "İHBAR TAZMİNATI BORDROSU";
  const name = `${slip.person.firstName} ${slip.person.lastName}`;
  const gross = Number(slip.localGross) + Number(slip.otherPayments);
  const left = [
    line("Aylık Brüt Kazanç", amount(slip.localGross)),
    line("Diğer Ödemeler", amount(slip.otherPayments)),
    line("Aylık Toplam Kazanç", amount(gross.toFixed(2))),
  ];
  const right = isSeverance
    ? [
        line("Kıdeme Esas Ücret", amount(slip.severanceBase)),
        line("Kıdem Tazminatı", amount(slip.severanceGross)),
        line("Damga Vergisi", `${amount(slip.severanceStampTax)} &nbsp; (% 0,759)`),
        `<tr><td class="l"><b>NET ÖDENEN</b></td><td class="c">:</td><td class="u"><b>${amount(slip.severanceNet)}</b></td></tr>`,
      ]
    : [
        line("İhbar Süresi", `${slip.noticeDays} gün`),
        line("İhbar Tazminatı", amount(slip.noticeGross)),
        line("Gelir Vergisi", amount(slip.noticeIncomeTax)),
        line("Damga Vergisi", `${amount(slip.noticeStampTax)} &nbsp; (% 0,759)`),
        `<tr><td class="l"><b>NET ÖDENEN</b></td><td class="c">:</td><td class="u"><b>${amount(slip.noticeNet)}</b></td></tr>`,
      ];
  const words = isSeverance ? slip.severanceInWords : slip.noticeInWords;
  const service = `${slip.years} Yıl / ${slip.months} Ay / ${slip.days} Gün (Toplam ${slip.totalDays} Gün Çalışmıştır.)`;
  return `<section>
<h1>${title}</h1>
<div class="box">
  <h2>İŞVEREN</h2>
  <table>${[
    line("İşverenin Ünvanı", esc(slip.employer.title)),
    line("Sicil No", esc(slip.employer.sicil)),
    line("Vergi No / Dairesi", `${esc(slip.employer.taxNumber)} &nbsp; / &nbsp; ${esc(slip.employer.taxOffice)}`),
    line("İşveren Adresi", esc(slip.employer.address)),
  ].join("")}</table>
  <h2>PERSONEL</h2>
  <div class="cols">
    <table>${[
      line("Adı Soyadı", esc(name)),
      line("Görevi / Departmanı", esc([slip.person.jobTitle, slip.department].filter(Boolean).join(" · "))),
      line("İşe Giriş Tarihi", tr(slip.startDate)),
      line("İşten Çıkış Tarihi", tr(slip.endDate)),
      line("Çalışma Süresi", esc(service)),
    ].join("")}</table>
    <table>${[
      line("T.C. Kimlik No", esc(slip.tcNo)),
      line("SSK Numarası", esc(slip.sgkNumber)),
      line("Şube", esc(slip.employer.branch ?? slip.workplace)),
    ].join("")}</table>
  </div>
  <h2>TAZMİNAT BİLGİLERİ</h2>
  <div class="cols"><table>${left.join("")}</table><table>${right.join("")}</table></div>
  <p class="words">Yalnız:/ &nbsp; ${esc(words)}</p>
</div>
<p class="note">Yukarıda ünvanı yazılı bulunan işverenimden ${isSeverance ? "kıdem" : "ihbar"} tazminatımın tamamını aldım. Hiçbir alacağım kalmamıştır. &nbsp; ...../...../.........</p>
<p class="sign">PERSONEL ADI SOYADI<br>${esc(name)}<br>İMZA</p>
</section>`;
}

/** Açılır pencere engeline takılmamak için pencere tıklama anında açılır, veri gelince doldurulur */
export function openPrintWindow() {
  return window.open("", "_blank", "width=900,height=1000");
}

export function printSeveranceSlip(slip: SeveranceSlip, target: Window | null = openPrintWindow()) {
  const pages = [slip.includeSeverance ? page(slip, "severance") : "", slip.includeNotice ? page(slip, "notice") : ""].filter(Boolean);
  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>Kıdem-İhbar Tazminatı Bordrosu · ${esc(slip.person.firstName)} ${esc(slip.person.lastName)}</title>
<style>@page{size:A4;margin:14mm}body{font:10px/1.45 system-ui,Segoe UI,Arial,sans-serif;color:#111}
section{page-break-after:always}section:last-child{page-break-after:auto}
h1{color:#c00;text-align:center;font-size:13px;border-top:1px solid #c00;border-bottom:1px solid #c00;padding:5px 0;margin:0 0 16px}
.box{border:1px solid #555}h2{font-size:10px;font-weight:600;border-bottom:1px solid #555;border-top:1px solid #555;margin:0;padding:3px 14px}
.box h2:first-child{border-top:0}table{border-collapse:collapse;margin:6px 14px 10px}td{padding:1px 4px;vertical-align:top}
td.l{width:110px}td.c{width:8px}td.u{border-bottom:1px solid #111}.cols{display:flex;justify-content:space-between;gap:20px}
.words{margin:6px 20px 10px}.note{margin:8px 10px}.sign{width:220px;margin:24px 60px 28px auto;text-align:center}</style></head><body>
${pages.join("")}
<script>window.onload=function(){window.print()}</script></body></html>`;
  const win = target;
  if (!win) return false;
  win.document.write(html);
  win.document.close();
  return true;
}
