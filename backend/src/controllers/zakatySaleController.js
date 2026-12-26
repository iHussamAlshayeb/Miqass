const Sale = require('../models/Sale');
const { presentStatus, processZakatyDocument } = require('../services/zakatyDocuments');

const getZakatySaleStatus = async (req, res) => {
  try {
    const sale = await Sale.findOne({ _id: req.params.saleId, tenantId: req.tenantId })
      .select('zakaty.status zakaty.externalInvoiceId zakaty.invoiceId zakaty.submittedAt zakaty.checkedAt zakaty.lastError')
      .lean();
    if (!sale) return res.status(404).json({ message: 'عملية البيع غير موجودة.' });
    return res.json({ zakaty: presentStatus(sale) });
  } catch {
    return res.status(500).json({ message: 'تعذر قراءة حالة Zakaty.' });
  }
};

const handle = (kind, param, submit) => async (req, res) => {
  const { httpStatus, body } = await processZakatyDocument({ kind, id: req.params[param], tenantId: req.tenantId, submit });
  return res.status(httpStatus).json(body);
};

module.exports = {
  getZakatySaleStatus,
  submitSaleToZakaty: handle('sale', 'saleId', true),
  reconcileZakatySale: handle('sale', 'saleId', false),
  submitRefundToZakaty: handle('refund', 'refundId', true),
  reconcileRefundZakaty: handle('refund', 'refundId', false),
};
