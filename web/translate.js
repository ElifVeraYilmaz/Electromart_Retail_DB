'use strict';
/*
 * Turkish / English switch. The pages are written in English; in Turkish mode every text node,
 * placeholder, title and aria-label is translated as it appears (a MutationObserver watches the page),
 * so renders, modals, toasts and confirm dialogs need no changes. Data from the database (product
 * names, addresses, descriptions) stays as stored, except category and store names.
 */

const LANG_KEY = 'electromart_lang';
let lang = (() => {
  try { const v = localStorage.getItem(LANG_KEY); if (v === 'tr' || v === 'en') return v; } catch (e) { /* storage blocked */ }
  return (navigator.language || '').toLowerCase().startsWith('tr') ? 'tr' : 'en';
})();

const TR = {
  // header, footer, navigation
  'technology & retail': 'teknoloji & perakende',
  'Products': 'Ürünler', 'Loyalty program': 'Sadakat programı', 'My account': 'Hesabım', 'Admin panel': 'Yönetim paneli',
  'Log in': 'Giriş yap', 'Log out': 'Çıkış', 'Reload data': 'Verileri yenile', 'ElectroMart home': 'ElectroMart ana sayfa',
  'COME301 Group 4, Database for a Retail Sales Company. An academic demo modeled on MediaMarkt; not affiliated with MediaMarkt. Data comes live from Supabase (PostgreSQL).':
    'COME301 Grup 4, Perakende Satış Şirketi Veritabanı. MediaMarkt model alınarak hazırlanmış akademik bir demodur; MediaMarkt ile bağlantısı yoktur. Veriler canlı olarak Supabase (PostgreSQL) üzerinden gelir.',
  'Loading…': 'Yükleniyor…', 'Connecting to the database.': 'Veritabanına bağlanılıyor.',
  'The database is not reachable': 'Veritabanına ulaşılamıyor', 'Try again': 'Tekrar dene',

  // storefront
  'Shop online. Check every store.': 'Online alışveriş yap. Her mağazayı kontrol et.',
  "Prices and stock come straight from each store's own inventory. Online orders ship from our central warehouse, and in-store purchases come off that store's own shelves.":
    'Fiyat ve stoklar doğrudan her mağazanın kendi envanterinden gelir. Online siparişler merkez depomuzdan gönderilir, mağaza alışverişleri o mağazanın kendi raflarından karşılanır.',
  'Browse products': 'Ürünleri incele', 'Compare store prices': 'Mağaza fiyatlarını karşılaştır', 'Best seller this month': 'Bu ayın en çok satanı',
  'Warehouse': 'Depo', 'Same product, a different stock level and price in every store.': 'Aynı ürün, her mağazada farklı stok ve fiyat.',
  'Live stock': 'Canlı stok', 'Showing prices and stock for the online store. Online orders ship from the central warehouse.':
    'Online mağazanın fiyat ve stokları gösteriliyor. Online siparişler merkez depodan gönderilir.',
  'Show prices for': 'Fiyatları göster', 'Online store (central warehouse)': 'Online mağaza (merkez depo)', 'All': 'Tümü',
  'Low stock': 'Az stok', 'Best seller': 'Çok satan', 'Search products': 'Ürün ara', 'Add to cart': 'Sepete ekle',
  'In-store price; switch to the online store to order': 'Mağaza fiyatı; sipariş için online mağazaya geçin',
  'Out of stock online': 'Online stokta yok',
  'No products match': 'Eşleşen ürün yok', 'Try another category or clear the search.': 'Başka bir kategori deneyin ya da aramayı temizleyin.',
  'Show all products': 'Tüm ürünleri göster', 'Product not found': 'Ürün bulunamadı', 'Back to products': 'Ürünlere dön',
  'Brand': 'Marka', 'Barcode': 'Barkod', 'Category': 'Kategori', 'List price': 'Liste fiyatı', 'Online price': 'Online fiyat',
  'Price and stock by store': 'Mağazalara göre fiyat ve stok',
  "Every store keeps its own stock and sets its own price. Some products aren't carried in every store.":
    'Her mağaza kendi stoğunu tutar ve kendi fiyatını belirler. Bazı ürünler her mağazada satılmaz.',
  'Store': 'Mağaza', 'Address': 'Adres', 'Price': 'Fiyat', 'Stock': 'Stok', 'Online store': 'Online mağaza',
  'Central warehouse': 'Merkez depo', 'Ships to your address': 'Adresinize gönderilir', 'Quantity': 'Adet',
  'Web Store': 'Web Mağazası', 'Web Store (warehouse)': 'Web Mağazası (depo)',

  // cart & checkout
  'Your cart': 'Sepetiniz', 'Your cart is empty.': 'Sepetiniz boş.', 'Continue shopping': 'Alışverişe devam et',
  'Remove': 'Kaldır', 'Checkout': 'Ödeme', 'Subtotal': 'Ara toplam', 'Shipping address': 'Teslimat adresi', 'Place order': 'Siparişi ver',
  'Decrease quantity': 'Adedi azalt', 'Increase quantity': 'Adedi artır',
  'Online orders need an account, so we know where to ship and can show you your order status.':
    'Online sipariş için hesap gerekir; böylece nereye göndereceğimizi biliriz ve sipariş durumunuzu gösterebiliriz.',
  'Register': 'Kayıt ol', 'Some items exceed available stock.': 'Bazı ürünler mevcut stoğu aşıyor.',
  'You are logged in as staff. Use': 'Personel olarak giriş yaptınız. Mağaza satışları için',
  'for in-store sales.': 'ekranını kullanın.',
  'Join the loyalty program from': 'Puan kazanmak ve seviye indirimi almak için',
  'to earn points and tier discounts.': 'sayfasından sadakat programına katılın.',

  // login & register
  'Customers and staff use the same form. Staff accounts open the admin panel.': 'Müşteriler ve personel aynı formu kullanır. Personel hesapları yönetim panelini açar.',
  'Email': 'E-posta', 'Password': 'Şifre', 'No account?': 'Hesabınız yok mu?', 'Demo accounts': 'Demo hesaplar',
  'Click to log in instantly.': 'Hemen giriş yapmak için tıklayın.', 'Use': 'Kullan',
  'Customer · Gold member · pw:': 'Müşteri · Altın üye · şifre:', 'Customer · not in loyalty program · pw:': 'Müşteri · sadakat programında değil · şifre:',
  'Admin · all stores · pw:': 'Admin · tüm mağazalar · şifre:', 'Store Manager · Kadıköy · pw:': 'Mağaza müdürü · Kadıköy · şifre:',
  'Store Manager · Web Store · pw:': 'Mağaza müdürü · Web Mağazası · şifre:', 'Cashier · Kadıköy · pw:': 'Kasiyer · Kadıköy · şifre:',
  'Create account': 'Hesap oluştur', 'First name': 'Ad', 'Last name': 'Soyad', 'Phone': 'Telefon', 'Birth date': 'Doğum tarihi',
  'City': 'Şehir', 'District': 'İlçe', 'Street': 'Sokak / cadde', 'Join the frequent-shopper (loyalty) program': 'Sadakat programına katıl',

  // loyalty page
  'Every purchase pays you back.': 'Her alışveriş size geri döner.',
  'ElectroMart Rewards is free. Earn points online and in every store, spend them like cash, and get up to 8% off as your tier grows.':
    'ElectroMart Rewards ücretsiz. Online ve tüm mağazalarda puan kazanın, puanları nakit gibi harcayın, seviyeniz yükseldikçe %8\'e varan indirim alın.',
  'Create an account and join': 'Hesap oluştur ve katıl', 'Member': 'Üye', 'Your name here': 'Adınız burada', 'Points': 'Puan',
  'Log in to use these benefits.': 'Bu avantajlardan yararlanmak için giriş yapın.',
  'Discounts and points only apply to orders placed by a signed-in member, or at the register when you show your card.':
    'İndirim ve puanlar yalnızca giriş yapmış üyelerin siparişlerinde ya da kasada kartınızı gösterdiğinizde geçerlidir.',
  'Four tiers, one card': 'Dört seviye, tek kart', 'Your tier depends on your total spending. Tiers only go up, never down.':
    'Seviyeniz toplam harcamanıza göre belirlenir. Seviyeler yalnızca yükselir, düşmez.',
  'off every order': 'her siparişte indirim', 'As soon as you join': 'Katıldığınız anda',
  '1 point for every 100 ₺': 'Her 100 ₺ için 1 puan', 'Spend points like cash, 1 point = 1 ₺': 'Puanlar nakit gibi, 1 puan = 1 ₺',
  'Purchase history in one place': 'Tüm alışveriş geçmişi tek yerde', 'Everything in Bronze': 'Bronz\'daki her şey', 'Everything in Silver': 'Gümüş\'teki her şey',
  'Everything in Gold': 'Altın\'daki her şey', 'Applies online and at the register': 'Online ve kasada geçerli',
  'Points and discount on the same order': 'Aynı siparişte puan ve indirim', 'Our highest tier, kept for good': 'En yüksek seviyemiz, kalıcı',
  'How it works': 'Nasıl çalışır', 'Join for free.': 'Ücretsiz katılın.', 'Create an account, or tick the loyalty box when you register.':
    'Hesap oluşturun ya da kayıt olurken sadakat kutusunu işaretleyin.', 'Identify yourself.': 'Kendinizi tanıtın.',
  'Log in when you order online, or give your card number or email at the register.': 'Online siparişte giriş yapın, kasada kart numaranızı ya da e-postanızı söyleyin.',
  'Collect points.': 'Puan toplayın.', 'You get 1 point for every 100 ₺ you pay, after discounts.': 'İndirimler düşüldükten sonra ödediğiniz her 100 ₺ için 1 puan kazanırsınız.',
  'Spend or climb.': 'Harcayın ya da yükselin.', 'Use points as cash on your next order, and move up a tier as your spending grows.':
    'Puanları sonraki siparişinizde nakit gibi kullanın; harcamanız arttıkça bir üst seviyeye geçin.',
  "Purchases without a card stay anonymous and don't earn points. Points from returned or cancelled items are taken back.":
    'Kartsız alışverişler anonim kalır ve puan kazandırmaz. İade ya da iptal edilen ürünlerin puanları geri alınır.',
  "See what you'd get": 'Ne kazanacağınızı görün', 'Order total (₺)': 'Sipariş tutarı (₺)', 'Tier': 'Seviye', 'Tier discount': 'Seviye indirimi',
  'You pay': 'Ödeyeceğiniz', 'Points earned': 'Kazanılan puan', 'Your tier': 'Seviyeniz', 'See my points and orders': 'Puanlarımı ve siparişlerimi gör',
  'Start shopping': 'Alışverişe başla', 'Join ElectroMart Rewards': 'ElectroMart Rewards\'a katıl',
  'You have an account, so joining takes one click. Your past purchases count toward your first tier right away.':
    'Hesabınız olduğu için katılmak tek tık. Geçmiş alışverişleriniz ilk seviyenize hemen sayılır.',
  'View members in the admin panel': 'Üyeleri yönetim panelinde gör',
  'Bronze': 'Bronz', 'Silver': 'Gümüş', 'Gold': 'Altın', 'Platinum': 'Platin',
  'BRONZE': 'BRONZ', 'SILVER': 'GÜMÜŞ', 'GOLD': 'ALTIN', 'PLATINUM': 'PLATİN',

  // account
  'Please': 'Lütfen', 'as a customer.': 'müşteri olarak.', 'Profile': 'Profil', 'Name': 'Ad soyad', 'Save contact info': 'İletişim bilgilerini kaydet',
  'Loyalty account': 'Sadakat hesabı', 'Card no': 'Kart no', 'Discount': 'İndirim', 'Points balance': 'Puan bakiyesi', 'Tier since': 'Seviye başlangıcı',
  'Highest tier reached.': 'En yüksek seviyeye ulaşıldı.', 'Earn 1 point per 100 ₺. Points can be used in stores and online.':
    'Her 100 ₺ için 1 puan kazanın. Puanlar mağazalarda ve online kullanılabilir.',
  'Change password': 'Şifre değiştir', 'Current password': 'Mevcut şifre', 'New password': 'Yeni şifre',
  'Passwords are kept by Supabase Auth, hashed, never as plain text.': 'Şifreler Supabase Auth\'ta hash\'lenerek saklanır, asla düz metin olarak tutulmaz.',
  'Purchase history': 'Alışveriş geçmişi', 'Both online orders and in-store purchases where you identified yourself with your loyalty card.':
    'Online siparişleriniz ve sadakat kartınızla yaptığınız mağaza alışverişleri.',
  'Date': 'Tarih', 'Channel': 'Kanal', 'Items': 'Ürünler', 'Total': 'Toplam', 'Status': 'Durum', 'Online': 'Online', 'Cancel': 'İptal',
  'Completed': 'Tamamlandı', 'No purchases yet.': 'Henüz alışveriş yok.', 'No purchases': 'Alışveriş yok',
  'You are not a member of the loyalty program. Members earn points on every purchase and Silver / Gold / Platinum tiers get extra discounts.':
    'Sadakat programı üyesi değilsiniz. Üyeler her alışverişte puan kazanır; Gümüş / Altın / Platin seviyeleri ek indirim alır.',
  'See all benefits': 'Tüm avantajları gör', 'Join loyalty program': 'Sadakat programına katıl',
  'PENDING': 'BEKLEMEDE', 'SHIPPED': 'KARGODA', 'DELIVERED': 'TESLİM EDİLDİ', 'CANCELLED': 'İPTAL', 'ALL': 'TÜMÜ',

  // admin chrome
  'Staff only': 'Yalnızca personel', 'The admin panel is only available to employees. Customer accounts cannot see this page.':
    'Yönetim paneli yalnızca çalışanlara açıktır. Müşteri hesapları bu sayfayı göremez.', 'Log in as staff': 'Personel olarak giriş yap',
  'No permission': 'Yetkiniz yok', 'Overview': 'Genel', 'Dashboard': 'Panel', 'Operations': 'İşlemler', 'Create Sale (POS)': 'Satış yap (POS)',
  'Returns': 'İadeler', 'Online Orders': 'Online siparişler', 'Store Inventory': 'Mağaza envanteri', 'Purchase Orders': 'Satın alma siparişleri',
  'Catalog': 'Katalog', 'Products & Categories': 'Ürünler ve kategoriler', 'Suppliers': 'Tedarikçiler', 'People': 'Kişiler',
  'Customers & Loyalty': 'Müşteriler ve sadakat', 'Employees': 'Çalışanlar', 'Analysis': 'Analiz', 'Sales Reports': 'Satış raporları',
  'Database Tables': 'Veritabanı tabloları', 'Admin': 'Admin', 'Store Manager': 'Mağaza müdürü', 'Cashier': 'Kasiyer',

  // dashboard
  'Revenue today': 'Bugünkü ciro', 'Revenue · last 30 days': 'Ciro · son 30 gün', 'Items below reorder level': 'Yeniden sipariş seviyesinin altındaki ürünler',
  'View': 'Gör', 'Pending online orders / open POs': 'Bekleyen online siparişler / açık satın alma siparişleri',
  'Sales by store · last 30 days': 'Mağazalara göre satış · son 30 gün', 'Daily revenue · last 14 days': 'Günlük ciro · son 14 gün', 'today': 'bugün',
  'Top products · last 30 days': 'En çok satanlar · son 30 gün', 'Product': 'Ürün', 'Units': 'Adet', 'No sales': 'Satış yok',
  'On hand': 'Eldeki', 'Reorder lvl': 'Sipariş seviyesi', 'All good': 'Her şey yolunda',
  'Concurrency control demo': 'Eşzamanlılık kontrolü demosu', 'Two customers try to buy the': 'İki müşteri aynı anda aynı ürünün',
  'last unit': 'son adedini',
  'of the same product at the same moment. With row locking (': 'almaya çalışıyor. Satır kilitleme ile (',
  ') the second transaction waits, sees 0 and rolls back. Without locking both read 1, both commit, and one unit is sold twice (lost update / overselling). This is a simulation; no data is written.':
    ') ikinci işlem bekler, 0 görür ve geri alınır. Kilit olmadan ikisi de 1 okur, ikisi de onaylanır ve tek ürün iki kez satılır (kayıp güncelleme / fazla satış). Bu bir simülasyondur; veri yazılmaz.',
  'Run with locking': 'Kilitle çalıştır', 'Run without locking': 'Kilitsiz çalıştır',

  // POS
  'Scan or type barcode': 'Barkodu okutun ya da yazın', 'Add by barcode': 'Barkodla ekle', 'Qty': 'Adet', 'Add': 'Ekle', 'Unit price': 'Birim fiyat',
  'Line': 'Satır', 'No items yet.': 'Henüz ürün yok.', 'Customer': 'Müşteri', 'Find': 'Bul', 'Complete sale': 'Satışı tamamla',
  'Anonymous sale (physical stores allow anonymous customers). Identify a loyalty member to apply tier discount and earn points:':
    'Anonim satış (fiziksel mağazalarda anonim müşteri kabul edilir). Seviye indirimi ve puan için sadakat üyesini bulun:',
  'Loyalty card no or email': 'Sadakat kart no ya da e-posta', 'Switch to anonymous': 'Anonime geç', 'No loyalty': 'Sadakat yok',
  'Automatic replenishment:': 'Otomatik stok yenileme:', 'stock fell below reorder level, purchase order(s) created:': 'stok yeniden sipariş seviyesinin altına düştü, satın alma siparişi oluşturuldu:',
  'Stock levels checked by the replenishment algorithm — no reorder needed.': 'Stoklar yenileme algoritmasıyla kontrol edildi; yeniden sipariş gerekmiyor.',
  'Your store is the web store; online sales are created by customers on the website.': 'Mağazanız web mağazası; online satışları müşteriler web sitesinden yapar.',

  // returns
  'Sale ID (receipt number)': 'Satış no (fiş numarası)', 'Look up sale': 'Satışı bul', 'Return history': 'İade geçmişi', 'Sale': 'Satış',
  'Refund': 'İade tutarı', 'Reason': 'Sebep', 'Employee': 'Çalışan', 'Item': 'Ürün', 'Sold': 'Satılan', 'Returned': 'İade edilen',
  'Return': 'İade', 'Restock': 'Stoğa geri koy', 'Process': 'İşle', 'Fully returned': 'Tamamı iade edildi', 'No returns': 'İade yok',
  'Sale not found.': 'Satış bulunamadı.', 'Customer: anonymous': 'Müşteri: anonim',
  'validate(): returned quantity can never exceed the purchased quantity; online orders must be DELIVERED. calculateRefund() deducts the proportional line discount.':
    'validate(): iade adedi satın alınan adedi asla geçemez; online siparişler TESLİM EDİLMİŞ olmalı. calculateRefund() orantılı satır indirimini düşer.',
  'Defective product': 'Arızalı ürün', 'Changed mind': 'Fikir değiştirdi',

  // online orders
  'Customer and address': 'Müşteri ve adres', 'Actions': 'İşlemler', 'Ship': 'Kargola', 'Mark delivered': 'Teslim edildi olarak işaretle', 'No orders': 'Sipariş yok',
  'Tracking number': 'Kargo takip no',

  // inventory
  '+ Add product to store': '+ Mağazaya ürün ekle', 'Run auto-replenishment': 'Otomatik yenilemeyi çalıştır', 'Sold (30 days)': 'Satılan (30 gün)',
  'Reorder level': 'Yeniden sipariş seviyesi', 'Reorder qty': 'Sipariş miktarı', 'Incoming': 'Yolda', 'OK': 'Yeterli', 'Edit': 'Düzenle',
  'Check reorder': 'Yenilemeyi kontrol et', 'Reorder': 'Sipariş ver', 'Unavailable': 'Satışta değil', 'inactive': 'pasif', 'No rows': 'Kayıt yok',
  'Rows highlighted are below': 'Vurgulu satırlar',
  '. "Run auto-replenishment" executes algorithm 3.5 for each of them: it skips products with enough incoming stock, picks the latest active supplier and creates a purchase order of':
    ' değerinin altında. "Otomatik yenilemeyi çalıştır" her biri için 3.5 algoritmasını çalıştırır: yolda yeterli stok olanları atlar, en son aktif tedarikçiyi seçer ve şu miktarda satın alma siparişi oluşturur:',
  'Quantity on hand': 'Eldeki miktar', 'Unit price (store specific)': 'Birim fiyat (mağazaya özel)', 'Reorder quantity': 'Yeniden sipariş miktarı',
  'Available for sale': 'Satışa açık', 'CHECK (quantity_on_hand >= 0) — stock can never be negative.': 'CHECK (quantity_on_hand >= 0) — stok asla negatif olamaz.',
  'Save': 'Kaydet', 'Initial quantity': 'Başlangıç miktarı', 'Unit price (blank = base price)': 'Birim fiyat (boş = taban fiyat)', 'Close': 'Kapat',
  'View purchase orders': 'Satın alma siparişlerini gör',

  // purchase orders
  '+ New purchase order': '+ Yeni satın alma siparişi', 'PO #': 'Sipariş no', 'Supplier': 'Tedarikçi', 'Total cost': 'Toplam maliyet',
  'Partial': 'Kısmi', 'Receive': 'Teslim al', 'Received': 'Teslim alındı', 'Open': 'Açık', 'New purchase order': 'Yeni satın alma siparişi',
  'Create PO': 'Siparişi oluştur', 'Unit cost': 'Birim maliyet', 'Ordered': 'Sipariş edilen', 'Receive now': 'Şimdi teslim al', 'Done': 'Tamam',

  // products
  'Search by name, brand or barcode': 'Ad, marka ya da barkodla ara', 'Search': 'Ara', '+ New product': '+ Yeni ürün', 'Base price': 'Taban fiyat',
  'Total stock': 'Toplam stok', 'Active': 'Aktif', 'Inactive': 'Pasif', 'Stock by store': 'Mağaza stokları', 'Deactivate': 'Pasifleştir', 'Activate': 'Aktifleştir',
  'Category tree': 'Kategori ağacı', 'Self-referencing': 'Kendine başvuran', 'builds the hierarchy.': 'kolonu hiyerarşiyi kurar.',
  'Add category': 'Kategori ekle', 'Description': 'Açıklama', 'Parent category': 'Üst kategori', '— none (root) —': '— yok (kök) —',
  'New product': 'Yeni ürün', 'Edit product': 'Ürünü düzenle', 'Product name': 'Ürün adı', 'Barcode (unique)': 'Barkod (benzersiz)', 'No product matches.': 'Eşleşen ürün yok.',

  // suppliers, customers, employees
  '+ New supplier': '+ Yeni tedarikçi', 'Company': 'Şirket', 'Contact': 'Yetkili', 'POs': 'Siparişler', 'New supplier': 'Yeni tedarikçi',
  'Company name': 'Şirket adı', 'Contact person': 'Yetkili kişi', 'Inactive suppliers are skipped by the automatic replenishment algorithm.':
    'Pasif tedarikçiler otomatik yenileme algoritmasında atlanır.',
  'Loyalty': 'Sadakat', 'Total spend': 'Toplam harcama', 'History': 'Geçmiş', 'End membership': 'Üyeliği bitir',
  '+ Hire employee': '+ Çalışan işe al', 'Job title': 'Unvan', 'Sales': 'Satışlar', 'Hire employee': 'Çalışan işe al', 'Hire': 'İşe al',
  'The new employee then creates a password on the Register page with this e-mail.': 'Yeni çalışan daha sonra bu e-postayla Kayıt ol sayfasında şifresini oluşturur.',
  'Admin can change job titles (Employee.changeJobTitle) and transfer employees between stores (Employee.transferTo).':
    'Admin unvanları değiştirebilir (Employee.changeJobTitle) ve çalışanları mağazalar arasında taşıyabilir (Employee.transferTo).',

  // reports & db
  'From': 'Başlangıç', 'To': 'Bitiş', 'Apply': 'Uygula', 'Sales history by store': 'Mağazalara göre satış geçmişi', 'Anonymous': 'Anonim',
  'Gross': 'Brüt', 'Discounts': 'İndirimler', 'Net revenue': 'Net ciro', 'Refunds': 'İadeler', 'Avg basket': 'Ort. sepet',
  'Products by revenue': 'Ciroya göre ürünler', 'Revenue': 'Ciro', 'Frequently bought together': 'Birlikte sık alınanlar',
  'Market basket analysis: pairs of products appearing in the same SALE.': 'Pazar sepeti analizi: aynı SALE kaydında birlikte geçen ürün çiftleri.',
  'Product A': 'Ürün A', 'Product B': 'Ürün B', 'Baskets': 'Sepet', 'Customer purchase history': 'Müşteri alışveriş geçmişi',
  'Select a registered customer.': 'Kayıtlı bir müşteri seçin.', 'No sales in range': 'Bu aralıkta satış yok', 'In store': 'Mağazada',
  'Live view of the 14 tables from the ER diagram. Every action in the demo (sales, returns, purchase orders, registrations…) changes these rows.':
    'ER diyagramındaki 14 tablonun canlı görünümü. Demodaki her işlem (satış, iade, satın alma, kayıt…) bu satırları değiştirir.',
  'Showing the latest 300 rows.': 'Son 300 satır gösteriliyor.',

  // toasts, confirms, errors
  'Logged out.': 'Çıkış yapıldı.', 'Not enough stock in the web store.': 'Web mağazasında yeterli stok yok.', 'Order cancelled.': 'Sipariş iptal edildi.',
  'Order cancelled, stock restored.': 'Sipariş iptal edildi, stok geri eklendi.', 'Order shipped.': 'Sipariş kargoya verildi.', 'Marked as delivered.': 'Teslim edildi olarak işaretlendi.',
  'Inventory updated.': 'Envanter güncellendi.', 'Product added to store.': 'Ürün mağazaya eklendi.', 'Nothing received.': 'Teslim alınan ürün yok.',
  'Product saved.': 'Ürün kaydedildi.', 'Category added.': 'Kategori eklendi.', 'Supplier added.': 'Tedarikçi eklendi.', 'Employee hired.': 'Çalışan işe alındı.',
  'Contact info updated.': 'İletişim bilgileri güncellendi.', 'Password changed.': 'Şifre değiştirildi.', 'Data reloaded from the database.': 'Veriler veritabanından yeniden yüklendi.',
  'Loyalty membership ended.': 'Sadakat üyeliği sonlandırıldı.', 'No product with this barcode.': 'Bu barkodla ürün yok.', 'Customer not found.': 'Müşteri bulunamadı.',
  'No products below reorder level.': 'Yeniden sipariş seviyesinin altında ürün yok.', 'All products are already listed in this store.': 'Tüm ürünler bu mağazada zaten var.',
  'Barcode must be unique.': 'Barkod benzersiz olmalı.', 'Email already in use (UNIQUE).': 'Bu e-posta zaten kullanılıyor (UNIQUE).',
  'Every line needs a quantity.': 'Her satırın bir adedi olmalı.', 'Quantity cannot be negative.': 'Adet negatif olamaz.',
  'Email or password is incorrect.': 'E-posta ya da şifre hatalı.', 'Current password is wrong.': 'Mevcut şifre yanlış.',
  'You are not allowed to change this record.': 'Bu kaydı değiştirme yetkiniz yok.',
  'This account is not linked to an active customer or employee.': 'Bu hesap aktif bir müşteri ya da çalışanla eşleşmiyor.',
  'Cancel this order?': 'Bu sipariş iptal edilsin mi?', 'Cancel this order and restock items?': 'Sipariş iptal edilip ürünler stoğa geri eklensin mi?',
  'End this loyalty membership? Points stay on the record but can no longer be used.': 'Sadakat üyeliği sonlandırılsın mı? Puanlar kayıtta kalır ama kullanılamaz.',
};

// Category names and descriptions (database data shown as labels).
Object.assign(TR, {
  'Phones & Tablets': 'Telefon ve Tablet', 'Smartphones': 'Akıllı Telefonlar', 'Tablets': 'Tabletler', 'TV & Audio': 'TV ve Ses',
  'Televisions': 'Televizyonlar', 'Headphones': 'Kulaklıklar', 'Computers': 'Bilgisayarlar', 'Laptops': 'Dizüstü Bilgisayarlar',
  'Gaming': 'Oyun', 'Consoles': 'Konsollar', 'Home Appliances': 'Ev Aletleri', 'Vacuum Cleaners': 'Süpürgeler', 'Kitchen': 'Mutfak',
  'Mobile devices': 'Mobil cihazlar', 'iOS and Android phones': 'iOS ve Android telefonlar', 'Tablets and e-readers': 'Tablet ve e-okuyucular',
  'Home entertainment': 'Ev eğlencesi', 'LED, QLED and OLED TVs': 'LED, QLED ve OLED TV\'ler', 'Wired and wireless headphones': 'Kablolu ve kablosuz kulaklıklar',
  'Laptops and desktops': 'Dizüstü ve masaüstü', 'Notebooks and ultrabooks': 'Notebook ve ultrabook\'lar', 'Consoles and accessories': 'Konsol ve aksesuarlar',
  'Home and handheld consoles': 'Ev ve el konsolları', 'Small and large appliances': 'Küçük ve büyük ev aletleri', 'Cordless and robot vacuums': 'Kablosuz ve robot süpürgeler',
  'Kitchen appliances': 'Mutfak aletleri',
});

const trCat = s => s.split(' › ').map(p => TR[p] || p).join(' › ');
const tierTr = t => TR[t] || t;
const ex = s => TR[s] || s;

// Sentences with numbers or names in them.
const TR_PATTERNS = [
  [/^(\d+) in stock at (.+)$/, (m, n, s) => `${ex(s)}: ${n} adet stokta`],
  [/^Only (\d+) left at (.+)$/, (m, n, s) => `${ex(s)}: son ${n} adet`],
  [/^Not sold at (.+)$/, (m, s) => `${ex(s)} mağazasında satılmıyor`],
  [/^Out of stock at (.+)$/, (m, s) => `${ex(s)}: stokta yok`],
  [/^Add (.+) to cart$/, (m, p) => `${p} ürününü sepete ekle`],
  [/^Remove (.+)$/, (m, p) => `${p} ürününü kaldır`],
  [/^Cart, (\d+) items$/, (m, n) => `Sepet, ${n} ürün`],
  [/^All (.+)$/, (m, c) => `Tümü: ${trCat(c.replace(/\b\w/g, x => x.toUpperCase()).replace('Tv & Audio', 'TV & Audio'))}`],
  [/^Showing prices and stock for the (.+) store\. Online orders always use web store prices\.$/, (m, s) => `${s} mağazasının fiyat ve stokları gösteriliyor. Online siparişler her zaman web mağazası fiyatlarını kullanır.`],
  [/^(₺[\d.,]+) each$/, (m, p) => `adet fiyatı ${p}`],
  [/^Welcome, (.+)!$/, (m, n) => `Hoş geldin, ${n}!`],
  [/^Welcome back, (.+)\.$/, (m, n) => `Tekrar hoş geldin, ${n}.`],
  [/^Redeem my (\d+) points \(1 point = 1 ₺\)$/, (m, n) => `${n} puanımı kullan (1 puan = 1 ₺)`],
  [/^Redeem (\d+) points$/, (m, n) => `${n} puanı kullan`],
  [/^discount \((\d+)%\)$/, (m, n) => `indirimi (%${n})`],
  [/^Tier discount \((\d+)%\)$/, (m, n) => `Seviye indirimi (%${n})`],
  [/^Your (\w+) membership takes (\d+)% off every order$/, (m, t, n) => `${tierTr(t[0].toUpperCase() + t.slice(1))} üyeliğiniz her siparişte %${n} indirim sağlıyor`],
  [/^Spend (₺[\d.,]+) more to reach (\w+)$/, (m, a, t) => `${tierTr(t)} seviyesi için ${a} daha harcayın`],
  [/^Your next purchase moves you up to (\w+)\.?$/, (m, t) => `Bir sonraki alışverişinizde ${tierTr(t)} seviyesine geçersiniz.`],
  [/^You're a (\w+) member with (\d+) points to spend\. (.*)$/, (m, t, n, rest) => `${tierTr(t)} üyesisiniz, harcanabilir ${n} puanınız var. ${trSentence(rest)}`],
  [/^(₺[\d.,]+) to go$/, (m, a) => `${a} kaldı`],
  [/^From (₺[\d.,]+) total spending$/, (m, a) => `Toplam ${a} harcamadan itibaren`],
  [/^(\d+)% off every order$/, (m, n) => `Her siparişte %${n} indirim`],
  [/^\+(\d+) points \((₺[\d.,]+) to spend later\)$/, (m, n, a) => `+${n} puan (sonra harcamak için ${a})`],
  [/^(\d+) returned$/, (m, n) => `${n} iade edildi`],
  [/^(\d+) sales$/, (m, n) => `${n} satış`],
  [/^(.+) — (₺[\d.,]+) \(stock (\d+)\)$/, (m, p, a, n) => `${p} — ${a} (stok ${n})`],
  [/^Sale #(\d+) · (.+)$/, (m, id, rest) => `Satış #${id} · ${rest.split(' · ').map(ex).join(' · ')}`],
  [/^Customer: (.+?)( · Online order)?$/, (m, c, o) => `Müşteri: ${c === 'anonymous' ? 'anonim' : c}${o ? ' · Online sipariş' : ''}`],
  [/^(.+), barcode$/, (m, b) => `${b}, barkod`],
  [/^(.+) · (\d+) products$/, (m, d, n) => `${ex(d)} · ${n} ürün`],
  [/^Your role \((.+)\) cannot access this page\.$/, (m, r) => `Rolünüz (${ex(r)}) bu sayfaya erişemez.`],
  [/^shipped (.+)$/, (m, d) => `kargoya verildi ${d}`],
  [/^delivered (.+)$/, (m, d) => `teslim edildi ${d}`],
  [/^Hired (.+)$/, (m, d) => `İşe giriş ${d}`],
  [/^Only below reorder level \((\d+)\)$/, (m, n) => `Yalnızca sipariş seviyesinin altındakiler (${n})`],
  [/^· (\d+)% discount · from (₺[\d.,]+)$/, (m, n, a) => `· %${n} indirim · ${a} ve üzeri`],
  [/^Receive PO #(\d+)$/, (m, n) => `#${n} satın alma siparişini teslim al`],
  [/^(.+) → (.+)\. Received items are added to store inventory\.$/, (m, s, t) => `${s} → ${ex(t)}. Teslim alınan ürünler mağaza envanterine eklenir.`],
  [/^Ship order #(\d+)$/, (m, n) => `#${n} siparişi kargola`],
  [/^(.+), all stores$/, (m, r) => `${ex(r)}, tüm mağazalar`],
  [/^(Admin|Store Manager|Cashier), (.+)$/, (m, r, s) => `${ex(r)}, ${ex(s)}`],
  [/^Add product to (.+)$/, (m, s) => `${ex(s)} mağazasına ürün ekle`],
  [/^(.+) @ (.+)$/, (m, p, s) => `${p} @ ${ex(s)}`],
  [/^Auto-replenishment · (.+)$/, (m, s) => `Otomatik yenileme · ${ex(s)}`],
  [/^(\d+) product\(s\) checked, $/, (m, n) => `${n} ürün kontrol edildi, `],
  [/^ purchase order\(s\) created\.$/, () => ' satın alma siparişi oluşturuldu.'],
  [/^(.+) added to cart\.$/, (m, p) => `${p} sepete eklendi.`],
  [/^Order #(\d+) placed! ?(\+(\d+) points\.)?$/, (m, id, p, n) => `#${id} numaralı sipariş alındı!${n ? ` +${n} puan.` : ''}`],
  [/^🎉 Your tier was upgraded to (\w+)!$/, (m, t) => `🎉 Seviyeniz ${tierTr(t)} oldu!`],
  [/^Sale #(\d+) completed\.$/, (m, n) => `#${n} numaralı satış tamamlandı.`],
  [/^(\d+) purchase order\(s\) created automatically\.$/, (m, n) => `${n} satın alma siparişi otomatik oluşturuldu.`],
  [/^Return #(\d+) processed\. Refund (.+)\.$/, (m, n, a) => `#${n} numaralı iade işlendi. İade tutarı ${a}.`],
  [/^(\d+) unit\(s\) received into inventory\.$/, (m, n) => `${n} adet envantere teslim alındı.`],
  [/^Purchase order #(\d+) created\.$/, (m, n) => `#${n} numaralı satın alma siparişi oluşturuldu.`],
  [/^(.+) is now (.+)\.$/, (m, p, t) => `${p} artık ${ex(t)}.`],
  [/^(.+) transferred to (.+)\.$/, (m, p, s) => `${p}, ${ex(s)} mağazasına taşındı.`],
  [/^Welcome to the loyalty program! Card (.+)$/, (m, c) => `Sadakat programına hoş geldiniz! Kart no ${c}`],
  [/^Account created\. Welcome, (.+)!$/, (m, n) => `Hesap oluşturuldu. Hoş geldin, ${n}!`],
  [/^(.+) is not sold at (.+)\.$/, (m, p, s) => `${p}, ${ex(s)} mağazasında satılmıyor.`],
  [/^Only (\d+) in stock\.$/, (m, n) => `Stokta yalnızca ${n} adet var.`],
  // database rule violations (see supabase/migrations)
  [/^INSUFFICIENT_STOCK: product (\d+) has (\d+) in stock, (\d+) requested$/, (m, p, h, r) => `Yetersiz stok: ${(getProduct(+p) || {}).product_name || p} için stokta ${h} adet var, ${r} istendi.`],
  [/^EXCESSIVE_RETURN: (\d+) of (\d+) units already returned, (\d+) more requested$/, (m, a, b, c) => `Fazla iade: ${b} adetten ${a} tanesi zaten iade edilmiş, ${c} adet daha istendi.`],
  [/^CROSS_BRANCH: product (\d+) is not sold at store (\d+)$/, (m, p, s) => `${(getProduct(+p) || {}).product_name || p}, ${ex((getStore(+s) || {}).store_name || s)} mağazasında satılmıyor.`],
  [/^ORDER_ALREADY_(\w+): .*$/, (m, st) => `Sipariş ${ex(st)} durumunda; yalnızca BEKLEMEDE siparişler iptal edilebilir. İade kullanın.`],
  [/^NOT_DELIVERED: online order (\d+) is (\w+), .*$/, (m, id, st) => `#${id} online siparişi ${ex(st)} durumunda; yalnızca teslim edilmiş siparişler iade edilebilir.`],
  [/^ANONYMOUS_WEB_ORDER: .*$/, () => 'Online sipariş için giriş yapmalısınız (web mağazasında anonim müşteri yok).'],
  [/^TOO_MANY_POINTS: .*$/, () => 'Bu siparişte kullanılabilecek puan sınırı aşıldı.'],
  [/^OVER_RECEIPT: (\d+) units remain on this line, (\d+) received$/, (m, a, b) => `Bu satırda ${a} adet kaldı, ${b} adet teslim alınmak istendi.`],
  [/^FORBIDDEN: (.*)$/, (m, why) => `Yetkiniz yok: ${why}`],
  [/^Supplier (\d+) is not active$/, (m, n) => `Tedarikçi ${n} aktif değil.`],
];

function trSentence(s) {
  if (TR[s]) return TR[s];
  for (const [re, fn] of TR_PATTERNS) { const m = s.match(re); if (m) return fn(...m); }
  if (s.includes(' › ')) { const c = trCat(s); if (c !== s) return c; }
  if (s.startsWith('/ ') && s.includes(' / ')) return s.split(' / ').map(ex).join(' / ');
  return s;
}

// Keeps the surrounding whitespace of a text node and translates its content.
function trText(v) {
  const m = v.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m[2] || !/[A-Za-z]/.test(m[2])) return v;
  const out = trSentence(m[2].replace(/\s+/g, ' '));
  return out === m[2].replace(/\s+/g, ' ') ? v : m[1] + out + m[3];
}

const SKIP = 'script, style, svg, .mono, .log, [data-notr]';
function translateNode(root) {
  if (lang !== 'tr' || !root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    if (root.parentElement && !root.parentElement.closest(SKIP)) { const t = trText(root.nodeValue); if (t !== root.nodeValue) root.nodeValue = t; }
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || root.closest(SKIP)) return;
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (tw.nextNode()) nodes.push(tw.currentNode);
  nodes.forEach(translateNode);
  [root, ...root.querySelectorAll('[placeholder],[title],[aria-label]')].forEach(el => {
    if (el.closest && el.closest(SKIP)) return;
    ['placeholder', 'title', 'aria-label'].forEach(a => {
      const v = el.getAttribute && el.getAttribute(a);
      if (v) { const t = trSentence(v); if (t !== v) el.setAttribute(a, t); }
    });
  });
}

const observer = new MutationObserver(muts => {
  if (lang !== 'tr') return;
  muts.forEach(m => {
    if (m.type === 'characterData') translateNode(m.target);
    else m.addedNodes.forEach(translateNode);
  });
});
observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

const nativeConfirm = window.confirm.bind(window);
window.confirm = msg => nativeConfirm(lang === 'tr' ? trSentence(msg) : msg);

function setLang(l) {
  lang = l;
  try { localStorage.setItem(LANG_KEY, l); } catch (e) { /* storage blocked */ }
  document.documentElement.lang = l;
}
document.documentElement.lang = lang;
translateNode(document.body);
