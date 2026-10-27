# Yetkilendirme: Nasıl Çalışır, Yeni Sayfa Nasıl Eklenir

## Kısaca nasıl çalışıyor

- Her sayfa ya da işlem bir **izne** bağlı. İzin adı `kaynak:işlem` biçiminde: `vehicles:manage`, `checkup:report` gibi.
- **Roller** izin taşır (Satış yöneticisi, Çalışan...). Roller ve izinleri **Yetkilendirme** ekranından yönetilir, kodda sabit değildir.
- Bir kişinin birden fazla rolü olabilir. Rolünde olmayan bir izin kişiye özel de verilebilir.
- **Menü** (frontend) ve **API** (backend) aynı izne bakar. Menüde görünmeyen sayfa adres yazılarak da açılamaz (403).
- **Herkese açık izinler:** `home:view` (Ana sayfa) ve `my-report:write` (Günlük raporum). Rolü ne olursa olsun herkeste vardır.
- **Admin** bütün izinlere sahiptir. Tek istisna çalışan sayfaları (Günlük kayıtlarım, Günlük raporum, Müşteri ziyaret raporum): Admin'de varsayılan olarak kapalıdır, Admin isterse Yetkilendirme → Roller → Admin'den kendine açar.
- **Ekipler:** Her ekibin bir yöneticisi var. Üyeler günlük rapor yazarken yönetici alıcı olarak hazır gelir. Rapor yalnızca seçilen alıcılara gider.

## Yeni sayfa eklerken yapılacaklar

### 1. İzni kataloğa ekle (frontend)

`frontend/app/(dashboard)/_lib/permission-catalog.ts`

Dosyadaki diğer girdilerin biçimini kopyalayarak yeni izni ekle: anahtar, ekranda görünecek ad, grup. `Permission` tipi bu dosyadan üretilir; ayrı bir listeye eklemeye gerek yok.

İzin adı örnekleri:
- Sayfayı görmek: `leave-requests:view`
- Kayıt girmek / düzenlemek: `leave-requests:manage`
- Kişinin kendi kaydı: `my-leave:write`

### 2. Menüye bağla (frontend)

`frontend/app/(dashboard)/_lib/navigation.ts` içine sayfayı ekle ve `permission` alanına yeni izni yaz.

Sayfa içinde bir butonu izne bağlamak için:

```tsx
{hasPermission(user, "leave-requests:manage") && <Button>Yeni talep</Button>}
```

### 3. Backend'e kopyala

```powershell
cd backend
npm.cmd run sync:permissions
```

Bu komut izin listesini frontend kataloğundan alıp `backend/src/constants/permissions.ts` dosyasını **yeniden yazar**. O dosyayı elle düzenleme, değişikliğin silinir.

### 4. API'yi izne bağla (backend)

Route dosyasında:

```ts
import { requirePermission } from "../middlewares/auth.js";

router.get("/", requirePermission("leave-requests:view"), controller.list);
router.post("/", requirePermission("leave-requests:manage"), controller.create);
```

- `requirePermission("a", "b")`: kişide **a veya b** varsa geçer.
- **`requireRole` kullanma.** Eski sistem; rolleri ekrandan değişen kişilerde yanlış sonuç verir.

### 5. Sayfa kimin için?

| Sayfa | Ne yapılır |
|---|---|
| Yönetim sayfası (liste, rapor, ayar) | Başka bir şey gerekmez. Admin otomatik görür, diğer rollere Yetkilendirme ekranından açılır. |
| Çalışanın kendi işi (kendi kaydı, kendi raporu) | İzni **iki** listeye ekle: `backend/src/constants/admin-permissions.ts` ve `frontend/app/(dashboard)/_lib/permissions.ts` içindeki `EMPLOYEE_ONLY_PERMISSIONS`. Admin'de kapalı başlar. |
| Herkes görmeli | `BASE_PERMISSIONS`'a ekle (iki tarafta da). Nadiren gerekir, önce ekiple konuş. |

### 6. Kontrol et

```powershell
cd backend;  npx.cmd tsc --noEmit
cd ../frontend; npx.cmd tsc --noEmit
```

Sonra tarayıcıda:
- [ ] Yetkilendirme → Roller'de yeni izin kutucuk olarak çıkıyor
- [ ] Admin'de açık (çalışan sayfasıysa kapalı)
- [ ] Bir role verip kaydedince o roldeki kişi sayfayı görüyor (sayfayı yenileyince, yeniden giriş gerekmez)
- [ ] İzni olmayan kişi menüde görmüyor; adresi elle yazınca 403 alıyor

## Dosya haritası

| Dosya | Ne işe yarar |
|---|---|
| `frontend/app/(dashboard)/_lib/permission-catalog.ts` | **İzinlerin tek kaynağı**: adları, grupları |
| `frontend/app/(dashboard)/_lib/permissions.ts` | `hasPermission`, herkese açık ve çalışan izinleri |
| `frontend/app/(dashboard)/_lib/navigation.ts` | Menü: hangi sayfa hangi izne bağlı |
| `backend/src/constants/permissions.ts` | `sync:permissions` üretir, **elle düzenlenmez** |
| `backend/src/constants/admin-permissions.ts` | Admin'e özel kurallar (çalışan sayfaları) |
| `backend/src/middlewares/auth.ts` | `requirePermission` |
| `backend/src/utils/effective-permissions.ts` | Kişinin izinlerini hesaplar (roller + kişiye özel + herkese açık) |

## Sık sorulanlar

**Rolümü değiştirdim, menüm değişmedi.** Kendi rolünü ve izinlerini değiştiremezsin; bunu başka bir yetkili yapmalı. Başkası değiştirdiyse sayfayı yenilemek yeterli.

**Yetkilendirme ekranını kim kullanabilir?** `permissions:manage` izni olanlar. Admin rolüne ve kendi yetkilerine dokunamazlar; Admin rolünü sadece Admin verir.

**Yeni eklenen kişinin rolü ne olur?** Kişiler formunda seçilen role göre otomatik verilir (Çalışan / Araç yöneticisi / Admin). Sonra Yetkilendirme'den değiştirilebilir.
