// ============================================================
// PAYBACK Assistent – domain map
// Loaded via importScripts() in background.js
// Loaded as first content script in manifest.json
// Loaded as <script> in popup.html
// ============================================================
//
// Key   = domain (without www.) to match against the current hostname
// Value = normalized Payback shop name, i.e. normalizeName(shop.name)
//
// ALSO exported: normalizeName(str), matchShop(hostname, shops),
// couponsForShop(shop, coupons) and isActivatableNow(coupon) – shared by background, overlay and popup.
//
// normalizeName transliterates German umlauts (ä→ae, ö→oe, ü→ue, ß→ss)
// before stripping everything non-alphanumeric. Without this step
// "Kärcher" would be mangled to "krcher" and the hostname fallback in
// matchShop() (kaercher.com → "kaercher") could never find the shop.
// If the function changes, the values below must be updated to match --
// they are not persisted anywhere, so no storage reset is needed.

function normalizeName(str) {
  if (!str) return '';
  return str
    .normalize('NFC')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    // strip remaining accents: é→e, å→a, ç→c ...
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

// Direct domain → normalized shop name lookup
// Used for fast, exact matching: cleanHostname → shopNormalizedName
const PAYBACK_DOMAIN_LOOKUP = {
  // ---- From user's domain list (sorted by domain) ----
  "123.live":                "123tv",
  "ab-in-den-urlaub.at":     "abindenurlaub",
  "aboutyou.at":             "aboutyou",
  "aboutyou.de":             "aboutyou",
  "acer.com":                "acer",
  "aeg.at":                  "aeg",
  "afbshop.at":              "afb",
  "afbshop.de":              "afb",
  "agathaswelt.at":          "agathaswelt",
  "agoda.com":               "agoda",
  "aliexpress.com":          "aliexpress",
  "all4golf.com":            "all4golfat",
  "allsaints.com":           "allsaints",
  "alps-resorts.com":        "alpsresorts",
  "alsa-hundewelt.de":       "alsahundewelt",
  "alternate.at":            "alternate",
  "alternate.de":            "alternate",
  "amorelie.at":             "amorelie",
  "aponeo.de":               "aponeo",
  "apple.com":               "apple",
  "asgoodasnew.de":          "asgoodasnew",
  "asambeauty.com":          "asambeauty",
  "ashampoo.com":            "ashampoo",
  "asmc.at":                 "asmc",
  "asos.com":                "asos",
  "ateliergoldner.at":       "ateliergoldner",
  "audible.de":              "audible",
  "audible.at":              "audible",
  "audible.com":             "audible",
  "autodoc.at":              "autodoc",
  "autodoc.de":              "autodoc",
  "hotel-bb.com":            "bbhotels",
  "babor.com":               "babor",
  "babymarkt.at":            "babymarkt",
  "babymarkt.de":            "babymarkt",
  "bader.at":                "bader",
  "baldur-garten.at":        "baldurgarten",
  "belstaff.com":            "belstaff",
  "benetton.com":            "benetton",
  "bergzeit.at":             "bergzeit",
  "bett1.at":                "bett1",
  "betten.at":               "bettenat",
  "bigbustours.com":         "bigbustours",
  "billiger-mietwagen.de":   "billigermietwagen",
  "biotikon.de":             "biotikon",
  "bjornborg.com":           "bjoernborg",
  "blue-tomato.com":         "bluetomato",
  "blutsgeschwister.de":     "blutsgeschwister",
  "boden.com":               "bodenat",
  "bodyworld.eu":            "bodyworld",
  "bookbeat.at":             "bookbeat",
  "booking.com":             "bookingcom",
  "bose.at":                 "bose",
  "bose.com":                "bose",
  "brasty.at":               "brasty",
  "braunhousehold.com":      "braun",
  "brax.com":                "brax",
  "brille24.at":             "brille24",
  "bstn.com":                "bstndach",
  "buddysim.com":            "buddysim",
  "buerostuhl24.at":         "buerostuhl24at",
  "bugatti-fashion.com":     "bugattifashion",
  "calida.com":              "calida",
  "calvinklein.at":          "calvinklein",
  "calvinklein.com":         "calvinklein",
  "camper.com":              "camper",
  "comma-store.eu":          "comma",
  "connox.at":               "connox",
  "conrad.at":               "conrad",
  "costakreuzfahrten.at":    "costakreuzfahrtenat",
  "cyberport.at":            "cyberport",
  "dazn.com":                "dazn",
  "deindesign.at":           "deindesign",
  "dekoria.at":              "dekoria",
  "demmelhuber.net":         "demmelhuber",
  "desigual.com":            "desigual",
  "deubaxxl.de":             "deubaxxl",
  "moderne-hausfrau.at":     "diemodernehausfrau",         // Payback: "Die moderne Hausfrau"
  "directferries.at":        "directferries",
  "discountlens.de":         "discountlens",
  "disneyplus.com":          "disney",
  "dreame.com":              "dreame",
  "learnattack.de":          "dudenlearnattack",
  "dyson.at":                "dyson",
  "dyson.com":               "dyson",
  "e-hoi.de":                "ehoide",
  "ebay.at":                 "ebay",
  "ebay.de":                 "ebay",
  "ebay.com":                "ebay",
  "ecco.com":                "ecco",
  "at.ecco.com":             "ecco",
  "eis.at":                  "eisat",
  "eleonto.com":             "eleonto",
  "elitepartner.at":         "elitepartner",
  "ellajuwelen.at":          "ellajuwelen",
  "elv.com":                 "elv",
  "emp.at":                  "emp",
  "ernstings-family.at":     "ernstingsfamily",
  "erwinmueller.at":         "erwinmueller",
  "euroflorist.at":          "euroflorist",
  "everdrop.at":             "everdrop",
  "expert.at":               "expert",
  "fabletics.at":            "fabletics",
  "falke.com":               "falke",
  "farfetch.com":            "farfetch",
  "fcbayern.com":            "fcbayernstore",
  "fielmann.at":             "fielmann",
  "flixbus.at":              "flixbus",
  "flixbus.de":              "flixbus",
  "footshop.at":             "footshop",
  "geliebtes-zuhause.at":    "geliebteszuhause",
  "getyourguide.at":         "getyourguide",
  "getyourguide.com":        "getyourguide",
  "getgoods.com":            "getgoods",
  "goodwheel.at":            "goodwheel",
  "grover.com":              "grover",
  "hm.com":                  "hm",
  "hemden.de":               "hemdende",
  "hessnatur.com":           "hessnatur",
  "holidaycheck.at":         "holidaycheck",
  "holidu.at":               "holidudach",
  "hotelbox.cc":             "hotelbox",
  "hotels.com":              "hotelscom",
  "hrs.com":                 "hrs",
  "hse.com":                 "hse24",
  "hunkemoller.at":          "hunkemoeller",
  "irobot.at":               "irobot",
  "jack-wolfskin.at":        "jackwolfskin",
  "jako.com":                "jako",
  "jdsports.at":             "jdsportsfashion",
  "jochen-schweizer.at":     "jochenschweizer",
  "joom.com":                "joom",
  "journaway.com":           "journawayde",
  "judithwilliams.com":      "judithwilliams",
  "kapten-son.com":          "kaptenson",
  "kenwoodworld.com":        "kenwood",
  "kfzteile24.de":           "kfzteile24",
  "kiehls.at":               "kiehls",
  "kinguin.net":             "kinguin",
  "krups.at":                "krups",
  "kytary.at":               "kytary",
  "kaercher.com":            "kaercher",
  "ltur.com":                "ltur",
  "landal.com":              "landalgreenparks",
  "lascana.at":              "lascana",
  "lastminute.at":           "lastminutecom",
  "lastminute.com":          "lastminutecom",
  "lego.com":                "lego",
  "leifheit.at":             "leifheit",
  "lenovo.com":              "lenovo",
  "lenstore.at":             "lenstore",
  "leonardo-hotels.com":     "leonardohotelseur",
  "lloyd.com":               "lloyd",
  "loaded.com":              "loaded",
  "loberon.at":              "loberon",
  "lookfantastic.at":        "lookfantastic",
  "luxecosy.com":            "luxecosy",
  "madeleine.at":            "madeleine",
  "mango.com":               "mango",
  "marc-o-polo.com":         "marcopolo",
  "marionnaud.at":           "marionnoud",
  "mediashop.tv":            "mediashop",
  "medimops.de":             "medimops",
  "medion.com":              "medionat",
  "mey.com":                 "mey",
  "mey-edlich.de":           "meyedlich",
  "michaelkors.at":          "michaelkors",
  "michaelkors.com":         "michaelkors",
  "midnightdeal.at":         "midnightdealde",
  "mietwagencheck.de":       "mietwagencheck",
  "misterspex.at":           "misterspex",
  "momoxfashion.com":        "momoxfashion",
  "more-and-more.com":       "moremore",
  "mydays.at":               "mydays",
  "mymuesli.com":            "mymuesli",
  "myposter.at":             "myposter",
  "myprotein.at":            "myprotein",
  "natures-finest.at":       "naturesfinest",
  "net-a-porter.com":        "netaporter",
  "niche-beauty.com":        "nichebeauty",
  "nici.de":                 "nici",
  "nike.com":                "nike",
  "nike.at":                 "nike",
  "ninjakitchen.at":         "sharkninja",                 // formerly "Ninja Kitchen" -> SharkNinja
  "nordpass.com":            "nordpass",
  "nordvpn.com":             "nordvpn",
  "notino.at":               "notino",
  "nuk.com":                 "nuk",
  "oakley.com":              "oakley",
  "odlo.com":                "odlo",
  "office-discount.at":      "officediscount",
  "oralb.de":                "oralb",
  "orion.at":                "orion",
  "orion.co.at":             "orionleuchten",
  "outletcity.com":          "outletcitymetzingen",
  "paramountplus.com":       "paramount",
  "parship.at":              "parship",
  "patriziapepe.com":        "patriciapepe",               // Payback: "Patricia Pepe"
  "paulhewitt.com":          "paulhewitt",
  "paulmann.com":            "paulmannlicht",
  "pepejeans.com":           "pepejeans",
  "pergolux.at":             "pergolux",
  "petsdeli.de":             "petsdeli",
  "petspremium.de":          "petspremium",
  "pferde-gold.de":          "pferdegold",
  "poloclub.com":            "poloclub",
  "princess.com":            "princesscruises",
  "proshop.at":              "proshop",
  "ralphlauren.at":          "ralphlauren",
  "ralphlauren.com":         "ralphlauren",
  "ray-ban.com":             "rayban",
  "rayher.com":              "rayher",
  "rebuy.de":                "rebuy",
  "reebok.eu":               "reebok",
  "reifenshop.at":           "reifenshopat",
  "reisefux.travel":         "reisefux",
  "reolink.com":             "reolink",
  "roastmarket.de":          "roastmarket",
  "rowenta.at":              "rowenta",
  "soliver.at":              "soliver",
  "samsung.com":             "samsung",
  "samsung.at":              "samsung",
  "saturo.com":              "saturo",
  "scoyo.de":                "scoyo",
  "seidensticker.com":       "seidensticker",
  "sensilab.at":             "sensilab",
  "sephora.at":              "sephora",
  "sharkclean.eu":           "sharkninja",                 // formerly "Shark Clean" -> SharkNinja
  "shirtinator.at":          "shirtinator",
  "shoe4you.com":            "shoe4you",
  "shop4runners.com":        "shop4runners",
  "silkes-weinkeller.de":    "silkesweinkeller",
  "skechers.at":             "skechers",
  "skechers.com":            "skechers",
  "sky.at":                  "sky",
  "sonnenklar.tv":           "sonnenklartv",
  "sonos.com":               "sonos",
  "sony.at":                 "sony",
  "sony.com":                "sony",
  "sport-thieme.at":         "sportthieme",
  "sportscheck.at":          "sportscheck",
  "sportwerk.com":           "sportwerk",
  "stradivarius.com":        "stradivarius",
  "sunnycars.at":            "sunnycars",
  "superdry.com":            "superdry",
  "tamaris.com":             "tamaris",
  "taschenkaufhaus.de":      "taschenkaufhaus",
  "tefal.at":                "tefal",
  "tempur.com":              "tempur",
  "tennis-point.at":         "tennispoint",
  "terracanis.com":          "terracanis",
  "teufel.at":               "teufel",
  "ticketmaster.at":         "ticketmaster",
  "tink.at":                 "tink",
  "tkmaxx.com":              "tkmaxx",
  "tom-tailor.at":           "tomtailor",
  "tommy.com":               "tommyhilfiger",
  "tretter.com":             "tretter",
  "trip.com":                "tripcom",
  "tuicruises.com":          "tuicruises",
  "ullapopken.at":           "ullapopken",
  "underarmour.at":          "underarmout",                // Payback typo: "Under Armout"
  "underarmour.com":         "underarmout",
  "urbanoutfitters.com":     "urbanoutfitters",
  "urlaubsbox.com":          "urlaubsbox",
  "valmano.at":              "valmano",
  "vbs-hobby.com":           "vbs",
  "vertbaudet.at":           "vertbaudet",
  "verticalextreme.de":      "verticalextreme",
  "vidaxl.at":               "vidaxlat",
  "vorteilshop.com":         "vorteilshop",
  "we-are.travel":           "wearetravel",
  "weekday.com":             "weekday",
  "weg.de":                  "wegde",
  "westwing.at":             "westwing",
  "wickey.at":               "wickeyat",
  "withings.com":            "withings",
  "wolfsblut.com":           "wolfsblut",
  "wolt.com":                "wolt",
  "zattoo.com":              "zattoo",
  "zoo2go.com":              "zoo2go",
  "zoologo.at":              "zoologo",
  "zotter.at":               "zotterschokoladenmanufaktur", // Payback: "Zotter Schokoladen Manufaktur"

  // ---- Extra entries: shops from eCoupon list not in domain list ----
  "adidas.at":               "adidas",
  "adidas.com":              "adidas",
  "amazon.at":               "amazon",
  "amazon.de":               "amazon",
  "amazon.com":              "amazon",
  "apotheke.at":             "apothekeat",
  "austrian.com":            "austrianairlines",
  "babywalz.de":             "babywalz",
  "bitpanda.com":            "bitpanda",
  "bonprix.at":              "bonprix",
  "bosch-home.at":           "boschhausgeraete",             // Payback: "Bosch Hausgeräte"
  "bosch-home.com":          "boschhausgeraete",
  "buttinette.com":          "buttinette",
  "channel21.de":            "channel21",
  "christ.de":               "christ",
  "dm.at":                   "dmdrogeriemarkt",            // Payback: "dm Drogerie Markt"
  "douglas.at":              "douglas",
  "emma.de":                 "emma",
  "etsy.com":                "etsy",
  "expedia.at":              "expediaat",
  "fashionette.com":         "fashionette",
  "ferienwohnungen.de":      "ferienwohnungende",
  "fewo-direkt.de":          "fewodirekt",
  "flatex.at":               "flatex",
  "fressnapf.at":            "fressnapfat",
  "galaxus.at":              "galaxus",
  "gardena.com":             "gardena",
  "getsafe.com":             "getsafe",
  "gurkerl.at":              "gurkerl",
  "hagebau.at":              "hagebau",
  "hellofresh.at":           "hellofresh",
  "hervis.at":               "hervissports",
  "horizn-studios.com":      "horiznstudios",
  "humanic.at":              "humanic",
  "kurier.at":               "kurierat",
  "lampenwelt.at":           "lampenwelt",
  "lensbest.at":             "lensbest",
  "lensbest.de":             "lensbest",
  "lieferando.at":           "lieferandoat",
  "moemax.at":               "moemax",
  "n26.com":                 "n26",
  "nkd.com":                 "nkd",
  "notebooksbilliger.de":    "notebooksbilligerde",
  "oeticket.com":            "oeticketcom",
  "on.com":                  "on",
  "on-running.com":          "on",
  "ottoversand.at":          "otto",
  "otto.at":                 "otto",
  "parfumdreams.at":         "parfumdreams",
  "parfumdreams.de":         "parfumdreams",
  "shop-apotheke.at":        "shopapotheke",
  "shop-apotheke.eu":        "shopapotheke",
  "thalia.at":               "thalia",
  "thalia.de":               "thalia",
  "babywalz.at":             "babywalz",
  "heine.com":               "heine",
  "oeamtc.at":               "oeamtc",

  // ---- Corrections & new domains ----
  "bp.at":                   "bp",
  "bp.com":                  "bp",
  "hannoversche.at":         "hannoverscheleben",
  "hannoversche.de":         "hannoverscheleben",
  "maxenergy.at":            "maxenergy",
  "peterhahn.at":            "peterhahn",
  "philips-hue.com":         "philipshue",
  "puma.com":                "puma",
  "eu.puma.com":             "puma",
  "raisin.com":              "raisin",
  "readly.com":              "readly",
  "at.readly.com":           "readly",
  "reisewelt.at":            "reisewelt",
  "running-point.at":        "runningpointat",
  "schaefer-shop.at":        "schaefer",                     // Payback: "Schäfer"
  "sixt.at":                 "sixt",
  "sixt.de":                 "sixt",
  "takko.com":               "takko",
  "tfbank.at":               "tfbank",
  "tui.at":                  "tui",
  "tui.com":                 "tui",
  "universal.at":            "universalversandoesterreich",  // Payback: "Universal Versand Österreich"
  "vikingdirekt.at":         "viking",
  "walbusch.at":             "walbusch",
  "weloveholidays.at":       "weloveholidays",
  "wunschgutschein.at":      "wunschgutschein",
  "wutscher.com":            "sehenwutscher",
  "xxxlutz.at":              "xxxlutz",
  "yves-rocher.at":          "yvesrocher",
  "zalando-lounge.at":       "zalandolounge",
  "zooplus.at":              "zooplus",

  // ---- New partners (as of 2026-09-09) ----
  "bergfreunde.at":          "bergfreunde",
  "bergfreunde.de":          "bergfreunde",
  "cfab.com":                "cfabbycreamyfabrics",        // Payback: "cfab by creamy fabrics"
  "creamyfabrics.com":       "cfabbycreamyfabrics",
  "eurowings.com":           "eurowings",
  "eurowings-holidays.com":  "eurowingsholiday",           // Payback: "Eurowings Holiday" (without s)
  "freitag.ch":              "freitag",
  "gigasport.at":            "gigasport",
  "goldentree.de":           "goldentree",
  "grimaldi-lines.com":      "grimaldilines",
  "weareholy.com":           "holy",
  "huawei.com":              "huawei",
  "kastner-oehler.at":       "kastneroehler",              // Payback: "Kastner & Öhler"
  "matratzen-concord.at":    "matratzenconcord",
  "naturtreu.de":            "naturtreu",
  "newbalance.at":           "newbalance",
  "newbalance.de":           "newbalance",
  "prioritypass.com":        "prioritypass",
  "sharkninja.com":          "sharkninja",
  "tchibo.at":               "tchibo",
  "turbopass.com":           "turbopass",
  "zenhotels.com":           "zenhotels",

  // ---- New partners (as of 2026-09-28) ----
  // Payback newly lists Anker (power banks/chargers); the audio sub-brand
  // "Soundcore" has disappeared from the partner list. soundcore.com stays
  // deliberately unmapped -- the partner page names no sub-brands, so mapping
  // it to Anker would be a guess and could show a wrong °P badge.
  "anker.com":               "anker",

  // ---- New partners (as of 2026-11-24) ----
  // CHECK24: /online-punkten/check24, partnerShortName "check24_at"
  "check24.at":              "check24",
  // Scalable Capital: /online-punkten/scalablecapital, partnerShortName "f101428_at".
  // scalable.capital redirects Austrian visitors to at.scalable.capital.
  "scalable.capital":        "scalablecapital",
  "at.scalable.capital":     "scalablecapital",
  "de.scalable.capital":     "scalablecapital",
};

// ---- Shared helpers (background.js, content-notify.js, popup.js) ----

// PAYBACK's own reward shop. Built in because it is missing from alle-shops and
// only linked as an external tile without a partner ID on /online-punkten.
const REWARD_SHOP_HOST = 'praemien.payback.at';
const REWARD_SHOP = {
  slug: 'praemienshop',
  name: 'PAYBACK Prämienshop',
  points: '°Punkte einlösen',
  paybackUrl: 'https://praemien.payback.at/',
  isRewardShop: true, // points are redeemed here, so there is no "buy via PAYBACK" link
};

// Hostname → shop from the stored shop list (or null)
function matchShop(hostname, shops) {
  const cleanHost = hostname.replace(/^www\./, '');

  if (cleanHost === REWARD_SHOP_HOST) return REWARD_SHOP;

  // 1. Direct domain lookup via PAYBACK_DOMAIN_LOOKUP (most accurate)
  const normalizedFromMap = PAYBACK_DOMAIN_LOOKUP[cleanHost];
  if (normalizedFromMap) {
    const shop = shops.find(s => normalizeName(s.name) === normalizedFromMap);
    if (shop) return shop;
  }

  // 2. Check subdomain variants (e.g. at.ecco.com)
  for (const [domain, normedName] of Object.entries(PAYBACK_DOMAIN_LOOKUP)) {
    if (cleanHost === domain || cleanHost.endsWith('.' + domain)) {
      const shop = shops.find(s => normalizeName(s.name) === normedName);
      if (shop) return shop;
    }
  }

  // 3. Fallback: slug-based matching (catches shops not in domain map)
  const hostParts = cleanHost.split('.');
  for (const shop of shops) {
    const slug = (shop.slug || '').toLowerCase();
    if (!slug) continue;
    if (hostParts.some(part => part === slug)) return shop;
    if (cleanHost.startsWith(slug + '.') || cleanHost === slug) return shop;
    // Normalized name match (e.g. "ABOUT YOU" → "aboutyou" matches "aboutyou.de")
    const normedName = normalizeName(shop.name);
    if (normedName.length > 3 && hostParts.some(p => normalizeName(p) === normedName)) return shop;
    const normedSlug = normalizeName(slug);
    if (normedSlug.length > 3 && hostParts.some(p => normalizeName(p) === normedSlug)) return shop;
  }
  return null;
}

// Coupons belonging to a shop. The reward shop's partnerShortName is unknown,
// so its coupons are matched by partner name ("PAYBACK Prämienshop").
function couponsForShop(shop, coupons) {
  if (shop.isRewardShop) {
    return coupons.filter(c => normalizeName(c.partnerName).includes('praemienshop'));
  }
  return coupons.filter(c => c.partnerShortName === shop.partnerShortName);
}

// Can the coupon be activated right now? Checked live instead of using
// c.activatable: the cache may be older than validFrom/validTo.
function isActivatableNow(c) {
  if (c.activated) return false;
  const now = Date.now();
  if (c.validFrom && new Date(c.validFrom).getTime() > now) return false;
  if (c.validTo   && new Date(c.validTo).getTime()   < now) return false;
  return true;
}
