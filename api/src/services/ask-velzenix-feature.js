'use strict';

const SettingsRepository = require('../repositories/settings.repository');

// Separate from ai_enabled: other modules may use AI without Ask Velzenix.
async function enabled(context) {
  const result = await new SettingsRepository().resolveGroup('features', context);
  const value = result?.status && result.data?.values?.ask_velzenix_enabled;
  return value === true || value === 'true';
}

async function requireEnabled(req, res, next) {
  try {
    const scope = require('./ask-velzenix-platform.service').scope(req);
    if (!(await enabled({ branchId: scope.branch_id, licenseId: scope.license })))
      return res.status(403).json({
        type: 'error',
        code: 'ASK_VELZENIX_DISABLED',
        message: 'Ask Velzenix is off. An owner can enable it in Settings → Features → Ask Velzenix.',
        data: null,
      });
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { enabled, requireEnabled };
