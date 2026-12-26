const VAT_NUMBER = /^3\d{13}3$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// بيانات البائع: الاسم والسجل يحددان الهوية في Zakaty، والباقي العنوان الوطني
const SELLER_FIELDS = ['legalName', 'crNumber', 'street', 'buildingNumber', 'district', 'additionalNumber', 'city', 'postalCode'];
const ADDRESS_FIELDS = ['street', 'buildingNumber', 'district', 'additionalNumber', 'city', 'postalCode'];

// "finalizing" حالة من مسار v1 (خطوات منفصلة)؛ في v2 هي نفس "activating"
const normalizeSetupStatus = (status) => (status === 'finalizing' ? 'activating' : status || '');

const toLatinDigits = (value) => String(value ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));

/** ينظف حقول البائع: مسافات زائدة، والأرقام العربية إلى لاتينية في الحقول الرقمية */
const normalizeSeller = (seller = {}) => {
  const clean = {};
  for (const key of SELLER_FIELDS) {
    const raw = typeof seller?.[key] === 'string' ? seller[key].trim() : '';
    clean[key] = ['crNumber', 'buildingNumber', 'additionalNumber', 'postalCode'].includes(key) ? toLatinDigits(raw).replace(/\s+/g, '') : raw;
  }
  return clean;
};

/** العنوان كما يطلبه Zakaty v2 (BR-KSA-37: مبنى 4 أرقام، BR-KSA-66: رمز بريدي 5 أرقام) */
const zakatySellerAddress = (seller) => {
  const clean = normalizeSeller(seller);
  return {
    street: clean.street,
    buildingNumber: clean.buildingNumber,
    district: clean.district,
    ...(clean.additionalNumber ? { additionalNumber: clean.additionalNumber } : {}),
    city: clean.city,
    postalCode: clean.postalCode,
    country: 'SA',
  };
};

const formatRiyadhDateTime = (value) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value)).map(({ type, value: part }) => [type, part]));
  return { issueDate: `${parts.year}-${parts.month}-${parts.day}`, issueTime: `${parts.hour}:${parts.minute}:${parts.second}` };
};

const presentZakatyConfig = (tenant) => {
  const settings = tenant?.taxSettings?.zakaty || {};
  return {
    hasApiKey: !!settings.apiKey,
    isProvisioned: !!settings.tenantId,
    keyIssuePending: !!settings.keyIssuingAt,
    setupStatus: normalizeSetupStatus(settings.setup?.status),
    setupError: settings.setup?.error || '',
    readyAt: settings.setup?.readyAt || null,
    // العنوان المحفوظ محلياً لم يصل Zakaty بعد (ربط قديم قبل v2، أو تعذر الحفظ)
    sellerProfilePending: !!settings.tenantId && !settings.sellerProfileSyncedAt,
    seller: Object.fromEntries(SELLER_FIELDS.map((key) => [key, settings.seller?.[key] || ''])),
  };
};

const FIELD_LABELS = {
  legalName: 'الاسم القانوني للمنشأة', crNumber: 'رقم السجل التجاري', street: 'الشارع',
  buildingNumber: 'رقم المبنى', district: 'الحي', additionalNumber: 'الرقم الإضافي', city: 'المدينة', postalCode: 'الرمز البريدي',
};

const validateSeller = (seller, requireLegalName = false) => {
  if (!seller || typeof seller !== 'object' || Array.isArray(seller)) return 'بيانات البائع مطلوبة.';
  const clean = normalizeSeller(seller);
  const limits = { crNumber: 30, street: 200, district: 100, city: 100 };
  if (requireLegalName || clean.legalName) limits.legalName = 200;
  for (const [key, max] of Object.entries(limits)) {
    if (!clean[key] || clean[key].length > max) return `${FIELD_LABELS[key]} مطلوب.`;
  }
  if (!/^\d{10}$/.test(clean.crNumber)) return 'رقم السجل التجاري 10 أرقام.';
  if (!/^\d{4}$/.test(clean.buildingNumber)) return 'رقم المبنى 4 أرقام كما في العنوان الوطني.';
  if (clean.additionalNumber && !/^\d{4}$/.test(clean.additionalNumber)) return 'الرقم الإضافي 4 أرقام كما في العنوان الوطني.';
  if (!/^\d{5}$/.test(clean.postalCode)) return 'الرمز البريدي 5 أرقام.';
  return null;
};

/** حفظ العنوان من الإعدادات: الاسم والسجل لا يتغيران بعد الربط، فيكفي التحقق من العنوان */
const validateZakatyConfig = (input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'بيانات الربط غير صالحة.';
  return validateSeller(input.seller);
};

const prepareZakatyProvisioning = (tenant, seller, environment, taxNumber = tenant?.taxSettings?.taxNumber) => {
  const sellerError = validateSeller(seller, true);
  if (sellerError) return { error: sellerError };
  if (!VAT_NUMBER.test(taxNumber || '')) return { error: 'الرقم الضريبي للصالون غير صالح.' };
  if (!['sandbox', 'simulation', 'production'].includes(environment)) return { error: 'بيئة Zakaty غير صالحة.' };
  const clean = normalizeSeller(seller);
  return { payload: {
    externalTenantId: String(tenant._id),
    tenant: {
      name: clean.legalName,
      vatNumber: taxNumber,
      crNumber: clean.crNumber,
      environment,
    },
    egsUnit: {
      name: `${clean.legalName} POS`.slice(0, 200),
      serialNumber: `MIQASS-${tenant._id}-POS-1`,
      invoiceTypeCode: '0100',
    },
  } };
};

const prepareZakatyInvoice = ({ tenant, sale, items, buyer, baseUrl }) => {
  const issues = [];
  const config = tenant?.taxSettings?.zakaty || {};
  const seller = config.seller || {};
  if (!baseUrl) issues.push('لم يُضبط عنوان خدمة Zakaty على الخادم.');
  if (!config.apiKey) issues.push('مفتاح Zakaty الخاص بالصالون غير محفوظ.');
  if (!UUID.test(config.egsUnitId || '')) issues.push('جهاز الفوترة غير محدد. اربط الصالون من إعدادات الفوترة الإلكترونية.');
  if (!VAT_NUMBER.test(tenant?.taxSettings?.taxNumber || '')) issues.push('الرقم الضريبي للبائع غير صالح.');
  if (config.tenantId && config.registeredVatNumber !== tenant?.taxSettings?.taxNumber) {
    issues.push('الرقم الضريبي تغير بعد تهيئة Zakaty. راجع الربط قبل الإرسال.');
  }
  if (config.tenantId && config.registeredCrNumber !== seller.crNumber) {
    issues.push('السجل التجاري تغير بعد تهيئة Zakaty. راجع الربط قبل الإرسال.');
  }
  if (!seller.legalName?.trim() && !tenant?.salonName) issues.push('اسم المنشأة غير موجود.');
  for (const key of ['crNumber', 'street', 'buildingNumber', 'city', 'postalCode']) {
    if (!seller[key]?.trim()) issues.push(`بيانات البائع ناقصة: ${FIELD_LABELS[key]}.`);
  }
  if (sale?.status !== 'Paid') issues.push('لا يمكن تجهيز فاتورة Zakaty قبل اكتمال الدفع.');
  if (!sale?.createdAt || Number.isNaN(new Date(sale.createdAt).getTime())) issues.push('تاريخ البيع غير صالح.');
  if (!Array.isArray(items) || items.length === 0) issues.push('لا توجد بنود محفوظة للبيع.');
  const buyerName = String(buyer?.name || sale?.customerSnapshot?.name || 'عميل نقدي').trim();
  if (!buyerName || buyerName.length > 200) issues.push('اسم العميل في الفاتورة غير صالح.');

  const lines = (items || []).map((item) => {
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    const lineTotal = Number(item.totalAmount);
    const discountAmount = Number(item.discountAmount || 0);
    const vatRate = Number(item.vatRate);
    if (!item.name || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0 ||
        !Number.isFinite(lineTotal) || !Number.isFinite(discountAmount) || !Number.isFinite(vatRate) ||
        Math.abs(quantity * unitPrice - discountAmount - lineTotal) > 0.011) {
      issues.push(`بند البيع ${item.name || 'غير معروف'} لا يطابق المبلغ المحفوظ.`);
    }
    if (vatRate !== 0.15) issues.push(`معدل الضريبة في بند ${item.name || 'غير معروف'} غير مدعوم حاليًا.`);
    return {
      name: item.name,
      quantity,
      unitCode: 'PCE',
      unitPrice,
      priceIncludesVat: true,
      vatRate: 15,
      taxCategory: 'S',
      discountAmount,
    };
  });
  const lineTotal = (items || []).reduce((sum, item) => sum + Number(item.totalAmount || 0), 0);
  if (!Number.isFinite(lineTotal) || Math.abs(lineTotal - Number(sale?.totalAmount || 0)) > 0.011) {
    issues.push('مجموع البنود لا يطابق إجمالي البيع المحفوظ.');
  }

  if (issues.length) return { ready: false, issues, payload: null };
  const { issueDate, issueTime } = formatRiyadhDateTime(sale.createdAt);
  const externalInvoiceId = `miqass:${tenant._id}:${sale._id}`;
  return {
    ready: true,
    issues: [],
    payload: {
      externalInvoiceId,
      idempotencyKey: externalInvoiceId,
      integrationSource: 'miqass-pos',
      egsUnitId: config.egsUnitId,
      invoiceNumber: sale.invoiceNumber,
      invoiceType: 'simplified',
      documentType: 'invoice',
      issueDate,
      issueTime,
      currencyCode: 'SAR',
      // البائع والجهاز يُرسلان صراحة حتى تبقى إعادة إرسال الفاتورة بنفس البيانات دائماً
      // (Zakaty يرفض نفس المعرّف ببيانات مختلفة)، ولو تغير العنوان المحفوظ في Zakaty لاحقاً
      seller: {
        name: seller.legalName?.trim() || tenant.salonName,
        vatNumber: tenant.taxSettings.taxNumber,
        crNumber: seller.crNumber,
        street: seller.street,
        buildingNumber: seller.buildingNumber,
        ...(seller.district ? { district: seller.district } : {}),
        ...(seller.additionalNumber ? { additionalNumber: seller.additionalNumber } : {}),
        city: seller.city,
        postalCode: seller.postalCode,
        country: 'SA',
      },
      buyer: { name: buyerName },
      items: lines,
    },
  };
};

/**
 * إشعار دائن (استرجاع) لفاتورة قُبلت في Zakaty: نفس فحوص الفاتورة على بنود الإشعار،
 * مع documentType=credit_note ومرجع للفاتورة الأصلية (رقمها وتاريخها وسبب الاسترجاع).
 */
const prepareZakatyCreditNote = ({ tenant, sale, refund, baseUrl }) => {
  const prepared = prepareZakatyInvoice({
    tenant,
    sale: {
      ...sale,
      _id: refund._id,
      status: 'Paid',
      invoiceNumber: refund.refundNumber,
      createdAt: refund.createdAt,
      totalAmount: refund.totalAmount,
    },
    items: refund.items,
    baseUrl,
  });
  const issues = [...prepared.issues];
  if (!['Accepted', 'AcceptedWithWarnings'].includes(sale?.zakaty?.status)) {
    issues.push(`أرسل الفاتورة الأصلية ${sale?.invoiceNumber || ''} إلى Zakaty أولاً؛ الإشعار الدائن يُربط بها.`);
  }
  if (issues.length) return { ready: false, issues, payload: null };
  const externalInvoiceId = `miqass:${tenant._id}:refund:${refund._id}`;
  return {
    ready: true,
    issues: [],
    payload: {
      ...prepared.payload,
      externalInvoiceId,
      idempotencyKey: externalInvoiceId,
      documentType: 'credit_note',
      billingReference: {
        invoiceNumber: sale.invoiceNumber,
        issueDate: formatRiyadhDateTime(sale.createdAt).issueDate,
        reason: String(refund.reason || 'استرجاع').slice(0, 200),
      },
    },
  };
};

module.exports = {
  SELLER_FIELDS, ADDRESS_FIELDS, normalizeSeller, normalizeSetupStatus, zakatySellerAddress, validateSeller,
  presentZakatyConfig, validateZakatyConfig, prepareZakatyProvisioning, prepareZakatyInvoice, prepareZakatyCreditNote,
};
