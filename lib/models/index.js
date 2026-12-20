'use strict';

/**
 * List of all supported meters. To add a model (e.g. 7KT1665 or the single-phase 7KT1661):
 *  1. Create a file in lib/models/ (template: siemens-7kt1666.js).
 *  2. Add it to MODELS here.
 *  3. Add it to the "model" dropdown in admin/jsonConfig.json.
 */

/** @type {import('./types').ModelDef[]} */
const MODELS = [require('./siemens-7kt1666')];

/**
 * Get a model by its ID.
 *
 * @param {string} id - model ID from the configuration
 * @returns {import('./types').ModelDef | undefined} model
 */
function getModel(id) {
    return MODELS.find(m => m.id === id);
}

module.exports = { MODELS, getModel };
