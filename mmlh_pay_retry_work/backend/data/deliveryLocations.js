// Approved delivery list and pricing (authoritative). Amounts are in KSh.
// Seeded into MongoDB on first start; after that the database (edited via the admin page) is the source of truth.
// Coordinates are intentionally null: they must be verified before GPS matching is enabled.

const slugify = name => name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const ZONES = {
  cbd:      { fee: 0,   type: 'nairobi_direct' },
  gikomba:  { fee: 200, type: 'nairobi_direct' },
  ngara:    { fee: 250, type: 'nairobi_direct' },
  close:    { fee: 300, type: 'nairobi_direct' },
  mid:      { fee: 400, type: 'nairobi_direct' },
  far:      { fee: 500, type: 'nairobi_direct' },
  extended: { fee: 600, type: 'nairobi_direct' },
  excluded: { fee: null, type: 'manual_review' },
  parcel:   { fee: null, type: 'parcel' }
};

const records = [];
// entries: 'Name' or ['Name', ['alias', ...]]
function add(zone, region, entries) {
  entries.forEach(entry => {
    const [name, aliases = []] = Array.isArray(entry) ? entry : [entry];
    const z = ZONES[zone];
    records.push({
      slug: slugify(name), name, aliases, region, zone,
      deliveryType: z.type, fee: z.fee,
      paymentOnDelivery: z.type === 'nairobi_direct',
      latitude: null, longitude: null, coordinatesVerified: false, radiusKm: null, active: true
    });
  });
}

// A. Nairobi CBD (free)
add('cbd', 'Nairobi CBD', [['Nairobi CBD', ['CBD']], ['City Centre', ['City Center']], 'KICC', 'Kenyatta Avenue', 'Kimathi Street', 'Moi Avenue', 'Tom Mboya Street', 'River Road', 'Haile Selassie Avenue', 'University Way', 'Luthuli Avenue', 'Muthurwa']);
// B, C
add('gikomba', 'Gikomba', ['Gikomba']);
add('ngara', 'Ngara', ['Ngara']);
// D. Close zone (KSh 300)
add('close', 'Central and western Nairobi', ['Upper Hill', 'Hurlingham', 'Kilimani', 'Kileleshwa', 'Parklands', 'Museum Hill', 'Riverside', 'Madaraka', 'Nairobi West', 'South B', 'South C', 'Industrial Area', 'Hazina', 'Mbagathi Way', 'Nyayo Stadium']);
add('close', 'Eastern and north-eastern Nairobi', ['Eastleigh', 'Shauri Moyo', 'Jericho', 'Kaloleni', 'Bahati', ['Makongeni, Nairobi', ['Makongeni (Nairobi)', 'Makongeni Nairobi']], 'Kariobangi North', 'Kariobangi South', 'Huruma', 'Mathare', 'Githurai', 'Baba Dogo', 'Allsops', 'Roasters', 'Donholm', 'Umoja', 'Dandora', 'Pipeline', 'Tena', 'Komarock', 'Kayole', 'Buruburu', 'Ruaraka', 'Roysambu', 'Zimmerman', 'Kasarani', ['Ruaraka environs', ['Ruaraka Environs']]]);
// E. Mid zone (KSh 400)
add('mid', 'Western and north-western areas', ['Lavington', 'Kawangware', 'Kangemi', 'Mountain View', 'Loresho', 'Kitisuru', 'Spring Valley', 'Gigiri', 'Muthaiga', 'Ridgeways', 'Garden Estate', 'Gachie', ['Kiambu Road (nearer sections)', ['Kiambu Road']]]);
add('mid', 'Northern areas', ['Kahawa West', 'Kahawa Sukari', ['Kahawa Wendani', ['Kahawa Wendani Estate']]]);
add('mid', 'Southern areas', [["Lang'ata", ['Langata', 'Lang’ata']], 'Kibera', 'Dagoretti Corner', 'Riruta', 'Uthiru', 'Ngando']);
// F. Far zone (KSh 500) - includes the overrides: Ruaka, Waithaka, Mwiki Kasarani, Thika Town
add('far', 'Nairobi outskirts', [['Karen', ['Karen (all sections)']], 'Hardy', 'Bogani', 'Runda', 'Nyari', 'Rosslyn', 'Lower Kabete', 'Kikuyu', 'Kinoo', 'Ruaka', 'Waithaka']);
add('far', 'Kiambu and satellite towns', [['Kiambu Town', ['Kiambu']], 'Ruiru', 'Kamakis', 'Membley', 'Tatu City', 'Juja', 'Kalimoni', ['Thika Town', ['Thika']], ['Mwiki, Kasarani', ['Mwiki Kasarani', 'Mwiki']]]);
add('far', 'Southern satellite towns', [['Ongata Rongai', ['Rongai']], 'Kiserian', 'Ngong', 'Kitengela', 'Athi River', 'Mlolongo', 'Syokimau', 'Isinya']);
// G. Extended zone (KSh 600)
add('extended', 'Outer Kiambu and Thika corridors', [['Makongeni, Thika', ['Makongeni (Thika)', 'Makongeni Thika']], 'Limuru', 'Githunguri', 'Tigoni']);
// H. Excluded: never given a Nairobi fee
add('excluded', 'Outside Nairobi zones', ['Gatundu', 'Mavoko', 'Ndenderu']);
// I. Parcel / courier delivery (fee configured separately)
add('parcel', 'Coast region', ['Mombasa', 'Nyali', 'Bamburi', 'Likoni', 'Changamwe', 'Kilifi', 'Malindi', 'Watamu', 'Mariakani', 'Mtwapa', 'Ukunda', 'Diani', 'Msambweni', 'Kwale', 'Voi', 'Taveta', 'Wundanyi', 'Mwatate']);
add('parcel', 'Nakuru and Rift Valley', ['Nakuru', 'Naivasha', 'Gilgil', 'Molo', 'Njoro', 'Narok', 'Mai Mahiu', 'Suswa', 'Eldoret', 'Burnt Forest', 'Turbo', 'Kapsabet', 'Nandi Hills', 'Kericho', 'Litein', 'Londiani', 'Bomet', 'Sotik', 'Longisa', 'Iten', 'Kapsowar', 'Kabarnet', 'Marigat', 'Eldama Ravine']);
add('parcel', 'Central Kenya', ['Nyeri', 'Karatina', 'Othaya', ["Murang'a", ['Muranga']], 'Kenol', 'Maragua', 'Kangema', 'Kerugoya', 'Kutus', "Wang'uru", 'Sagana', 'Ol Kalou', 'Engineer', 'Njabini', 'Nanyuki', 'Nyahururu', 'Rumuruti']);
add('parcel', 'Eastern Kenya', ['Machakos', 'Kangundo', 'Tala', 'Matuu', 'Wote', 'Sultan Hamud', 'Makindu', 'Kibwezi', 'Kitui', 'Mwingi', 'Mutomo', 'Embu', 'Runyenjes', 'Siakago', 'Meru', 'Nkubu', 'Maua', 'Chuka', 'Kathwana', 'Marimanti', 'Isiolo', 'Merti', 'Marsabit', 'Moyale', 'Garissa', 'Dadaab']);
add('parcel', 'Western Kenya', ['Kisumu', 'Ahero', 'Maseno', 'Siaya', 'Bondo', 'Ugunja', 'Yala', 'Homa Bay', 'Mbita', 'Oyugis', 'Kendu Bay', 'Migori', 'Rongo', 'Awendo', 'Kehancha', 'Kisii', 'Ogembo', 'Suneka', 'Nyamira', 'Keroka', 'Kakamega', 'Mumias', 'Butere', 'Malava', 'Bungoma', 'Webuye', 'Kimilili', 'Chwele', 'Busia', 'Malaba', 'Nambale', 'Funyula', 'Mbale', 'Luanda', 'Chavakali']);
add('parcel', 'Northern and north-western Kenya', ['Kitale', 'Kiminini', 'Endebess', 'Lodwar', 'Kakuma', 'Kapenguria', 'Makutano', 'Maralal', ["Archer's Post", ['Archers Post']], 'Hola', 'Garsen', 'Lamu', 'Mpeketoni', 'Wajir', 'Mandera']);

module.exports = { records, ZONES, slugify };
