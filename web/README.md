# ElectroMart – Database Management demo sitesi

ER diyagramındaki 14 tabloyu ve UML sınıf diyagramındaki metotları birebir taklit eden, kurulum gerektirmeyen demo.
Açık artırma modülü bilerek eklenmedi.

## Çalıştırma
Site canlı Supabase (PostgreSQL) veritabanına bağlı; veriler herkes için ortak. `index.html` dosyasını açmak ya da Netlify linki yeterli, internet bağlantısı gerekir.
Altbilgideki **Reload data** veritabanından yeniden okur. Demo verisini sıfırlamak için `supabase/seed.sql` Supabase SQL editöründe çalıştırılır.

## Demo hesapları
| Rol | E-posta | Şifre |
|---|---|---|
| Müşteri (Gold) | ali@example.com | demo1234 |
| Müşteri (sadakat yok) | emre@example.com | demo1234 |
| Admin (tüm mağazalar) | admin@electromart.com | staff123 |
| Mağaza müdürü – Kadıköy | ayse.yilmaz@electromart.com | staff123 |
| Mağaza müdürü – Web Store | deniz.aydin@electromart.com | staff123 |
| Kasiyer – Kadıköy | mehmet.kaya@electromart.com | staff123 |

Müşteri hesapları Admin Panel linkini görmez; `#/admin` adresini elle yazsalar da "Staff only" sayfası çıkar.

## Rol yetkileri (use case diyagramı, 1.4 / 1.6 / 1.8)
- **Cashier:** sadece kendi mağazası. Dashboard, satış (POS, barkodla ekleme dahil), iade, ürünleri görüntüleme (salt okunur)
- **Store Manager:** tüm mağazalar (network-wide oversight). Envanter, satın alma siparişleri, online siparişleri kargolama, ürün/kategori, tedarikçi, müşteri, çalışan, raporlar
- **Admin (veritabanı yöneticisi):** her şey + Database Tables (14 tablonun canlı görünümü), unvan değiştirme ve mağaza transferi

Web Store, 3.2'deki "merkez depo"dur: online siparişler sadece onun stoğunu, mağaza satışları sadece o mağazanın stoğunu düşürür.
Sadakat programı sayfası (`#/loyalty`) giriş yapmadan da görülebilir.

## Gösterilebilecek senaryolar
1. Müşteri olarak online sipariş → Gold indirimi + puan kazanma/harcama, web mağazada anonim alışveriş yok.
2. POS'ta stok yeniden sipariş seviyesinin altına düşünce **3.5 algoritması** otomatik PO oluşturur (log ekranda).
3. Envanter → "Run auto-replenishment": açık sipariş varsa yeni PO açmaz, aktif tedarikçi yoksa (Dyson) müdürü uyarır.
4. Purchase Orders → Receive: gelen ürün stoğa eklenir.
5. Returns: satılandan fazla / iki kez iade engellenir, iade tutarı indirim ve puan payı düşülerek hesaplanır.
6. Online Orders: PENDING → SHIPPED → DELIVERED / CANCELLED (OrderStatus enum).
7. Dashboard → Concurrency demo: `SELECT … FOR UPDATE` ile/olmadan son ürünü iki kişinin alması.
8. Reports: mağaza bazlı satış geçmişi, birlikte alınan ürünler (market basket), müşteri satın alma geçmişi.

Not: Girişler Supabase Auth ile yapılır; şifreler orada hash'lenmiş olarak tutulur. Rol, hesabın e-postasının EMPLOYEE ya da CUSTOMER tablosundaki karşılığından belirlenir. Erişim kuralları için `supabase/README.md`.
