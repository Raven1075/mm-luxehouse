const express = require('express');
const Brand = require('../models/Brand');
const Product = require('../models/Product');
const { requirePermission, dataScope } = require('../middleware/adminAuth');
const { slugify } = require('../services/catalogueMigration');
const { audit } = require('../services/audit');
const { invalidateStorefrontCatalogue } = require('../services/cache');

const router = express.Router();

router.use((req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  res.on('finish', () => { if (res.statusCode >= 200 && res.statusCode < 300) void invalidateStorefrontCatalogue(); });
  next();
});
const scope = req => dataScope(req);
const catalogue = {
  'Affordable': 'NAVIFORCE,CRRJU,BENYAR,OLEVS,LIGE,POEDAGAR,SKMEI,MEGIR,WINNER,FORSINING,SMAEL,PAGANI DESIGN,ADDIESDIVE,STEELDIVE,SAN MARTIN,BERNY,CADISEN,PARNIS,GUANQIN,SEAKOSS,TEVISE,SINOBI,CURREN,WEIDE,SHARK,SANDA,MINI FOCUS,JARAGAR,T-WINNER,AKNIGHT,YAZOLE,JSDUN,BINGER,AILANG,REWARD,GEEKTHINK',
  'International': 'CASIO,TIMEX,Q&Q,ALBA,SWATCH,FLIK FLAK,SEKONDA,ROTARY,LORUS,ACCURIST,LIMIT,INGERSOLL,INVICTA,ARMITRON,WENGER,VICTORINOX,MONDAINE,FESTINA,LOTUS,CALYPSO,POLICE,NAUTICA,ANNE KLEIN,NINE WEST,STUHRLING ORIGINAL,BULOVA,FOSSIL,SKAGEN,KOMONO',
  'Japanese': 'SEIKO,GRAND SEIKO,CITIZEN,ORIENT,ORIENT STAR,G-SHOCK,BABY-G,MINASE,KNOT,KUOE KYOTO,CREDOR,CAMPANOLA,RHYTHM,HAJIME ASAOKA',
  'Fashion': 'EMPORIO ARMANI,ARMANI EXCHANGE,MICHAEL KORS,DIESEL,GUESS,TOMMY HILFIGER,HUGO BOSS,CALVIN KLEIN,DANIEL WELLINGTON,OLIVIA BURTON,DKNY,KATE SPADE,COACH,LACOSTE,RALPH LAUREN,TED BAKER,KENNETH COLE,PIERRE CARDIN,VERSACE,GUCCI,PRADA,CHANEL,BURBERRY,DOLCE & GABBANA,VALENTINO,FERRAGAMO,FENDI,TORY BURCH,MARC JACOBS,KARL LAGERFELD,PHILIPP PLEIN,ROBERTO CAVALLI,MASERATI,LAMBORGHINI,FERRARI,PORSCHE DESIGN',
  'Luxury': 'ROLEX,OMEGA,CARTIER,TAG HEUER,BREITLING,HUBLOT,PATEK PHILIPPE,AUDEMARS PIGUET,RICHARD MILLE,IWC SCHAFFHAUSEN,JAEGER-LECOULTRE,VACHERON CONSTANTIN,LONGINES,TISSOT,RADO,TUDOR,ZENITH,PANERAI,FRANCK MULLER,CHOPARD,BREGUET,BLANCPAIN,BELL & ROSS,GIRARD-PERREGAUX,A. LANGE & SÖHNE,GLASHÜTTE ORIGINAL,ULYSSE NARDIN,ROGER DUBUIS,PIAGET,PARMIGIANI FLEURIER,BOVET,LAURENT FERRIER,H. MOSER & CIE,GREUBEL FORSEY,ARNOLD & SON,BREMONT,NORQAIN,CHRISTOPHER WARD,RAYMOND WEIL,MAURICE LACROIX,FREDERIQUE CONSTANT,BAUME & MERCIER,ORIS,MIDO,CERTINA,DOXA,ETERNA,JUNGHANS,MEISTERSINGER,NOMOS GLASHÜTTE,SINN,DAMASKO',
  'Smartwatch': 'APPLE,SAMSUNG,GARMIN,HUAWEI,XIAOMI,AMAZFIT,FITBIT,GOOGLE,ONEPLUS,OPPO,HONOR,REALME,CMF BY NOTHING,TICWATCH,POLAR,SUUNTO,COROS,WITHINGS,ZEBLAZE,HAYLOU,KIESLECT,COLMI,ROGBID,KOSPET,NOISE,FIRE-BOLTT,FASTRACK',
  'Sports': 'LUMINOX,MARATHON,TRASER,ALPINA,BALL WATCH,GLYCINE,EDOX,ZODIAC,SQUALE',
  'Modern': 'MVMT,NORDGREEN,UNIFORM WARES,STERnglas,ABOUT VINTAGE,BRAUN,MIANSAI,BREDA,VINCERO,PAUL HEWITT,LARSSON & JENNINGS,VOID WATCHES,TRIWA,INSTRMNT'
};
function clean(body) { const name = String(body?.name || '').trim(); const category = String(body?.category || '').trim(); if (!name || !category || name.length > 100 || category.length > 80) return null; return { name, slug: slugify(name), category, country: String(body.country || '').trim().slice(0, 80), logo: String(body.logo || '').trim().slice(0, 1000), description: String(body.description || '').trim().slice(0, 1000), active: body.active !== false, featured: !!body.featured, sortOrder: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0 }; }
async function seed(req) { const rows = Object.entries(catalogue).flatMap(([category, names]) => names.split(',').map(name => ({ category, name: name.trim() }))); await Brand.bulkWrite(rows.map(({ category, name }, sortOrder) => ({ updateOne: { filter: { ...scope(req), slug: slugify(name) }, update: { $setOnInsert: { ...scope(req), name, slug: slugify(name), category, active: true, featured: false, sortOrder } }, upsert: true } })), { ordered: false }); }

router.get('/', requirePermission('products:read'), async (req, res, next) => { try { await seed(req); const q = String(req.query.q || '').trim(); const filter = { ...scope(req) }; if (q) filter.name = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); if (req.query.category) filter.category = req.query.category; if (req.query.active !== undefined) filter.active = req.query.active === 'true'; const page = Math.max(1, Number(req.query.page) || 1), limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25)); const [brands, total] = await Promise.all([Brand.find(filter).sort({ featured: -1, sortOrder: 1, name: 1 }).skip((page - 1) * limit).limit(limit).lean(), Brand.countDocuments(filter)]); res.json({ brands, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }); } catch (error) { next(error); } });
router.post('/', requirePermission('products:manage'), async (req, res, next) => { try { const data = clean(req.body); if (!data) return res.status(400).json({ message: 'Enter a valid brand name and category.' }); if (await Brand.exists({ ...scope(req), slug: data.slug })) return res.status(409).json({ message: 'A brand with that name already exists.' }); const brand = await Brand.create({ ...scope(req), ...data }); await audit(req, 'brand.created', 'Brand', brand._id, { name: brand.name }); res.status(201).json({ brand }); } catch (error) { next(error); } });
router.patch('/:id', requirePermission('products:manage'), async (req, res, next) => { try { const brand = await Brand.findOne({ _id: req.params.id, ...scope(req) }); const data = clean(req.body); if (!brand) return res.status(404).json({ message: 'Brand not found.' }); if (!data) return res.status(400).json({ message: 'Enter a valid brand name and category.' }); if (await Brand.exists({ ...scope(req), slug: data.slug, _id: { $ne: brand._id } })) return res.status(409).json({ message: 'A brand with that name already exists.' }); brand.set(data); await brand.save(); await audit(req, 'brand.updated', 'Brand', brand._id, { name: brand.name }); res.json({ brand }); } catch (error) { next(error); } });
router.delete('/:id', requirePermission('products:manage'), async (req, res, next) => { try { const brand = await Brand.findOne({ _id: req.params.id, ...scope(req) }); if (!brand) return res.status(404).json({ message: 'Brand not found.' }); if (await Product.exists({ ...scope(req), brandId: brand._id })) return res.status(409).json({ message: 'This brand is used by products. Deactivate it instead.' }); await brand.deleteOne(); res.status(204).end(); } catch (error) { next(error); } });
module.exports = { router, seed };
