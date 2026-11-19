const AdminAuditLog = require('../models/AdminAuditLog');

function audit(req, action, entityType, entityId = '', metadata = {}) {
  return AdminAuditLog.create({
    shopId: req.adminUser && req.adminUser.shopId ? req.adminUser.shopId : null,
    actorUserId: req.adminUser ? req.adminUser._id : null,
    action,
    entityType,
    entityId: entityId ? String(entityId) : '',
    metadata,
    ip: req.ip || ''
  });
}

module.exports = { audit };
