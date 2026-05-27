const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 });

const CT_BASE = 'https://clinicaltrials.gov/api/v2';

function mapTrial(study) {
  const proto = study.protocolSection || {};
  const id = proto.identificationModule || {};
  const status = proto.statusModule || {};
  const design = proto.designModule || {};
  const desc = proto.conditionsModule || {};
  const arms = proto.armsInterventionsModule || {};
  const sponsor = proto.sponsorCollaboratorsModule || {};
  const contacts = proto.contactsLocationsModule || {};

  const nct_id = id.nctId || null;
  const title = id.briefTitle || id.officialTitle || null;
  const overallStatus = status.overallStatus || null;
  const phases = design.phases || [];
  const phase = phases.length > 0 ? phases.join(', ') : null;
  const conditions = desc.conditions || [];
  const interventions = (arms.interventions || []).map(i => i.name).filter(Boolean);
  const leadSponsor = (sponsor.leadSponsor || {}).name || null;
  const startDate = (status.startDateStruct || {}).date || null;
  const completionDate = (status.completionDateStruct || status.primaryCompletionDateStruct || {}).date || null;
  const enrollment = (design.enrollmentInfo || {}).count || null;
  const locations = contacts.locations || [];

  return {
    nct_id,
    title,
    status: overallStatus,
    phase,
    conditions,
    interventions,
    sponsor: leadSponsor,
    start_date: startDate,
    completion_date: completionDate,
    enrollment,
    locations_count: locations.length,
    url: nct_id ? `https://clinicaltrials.gov/study/${nct_id}` : null
  };
}

router.get('/', async (req, res) => {
  const { condition, intervention, sponsor, status, phase, limit = 10 } = req.query;

  const pageSize = Math.min(parseInt(limit) || 10, 20);

  const cacheKey = `trials:${condition}:${intervention}:${sponsor}:${status}:${phase}:${pageSize}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const params = { pageSize, format: 'json' };
    if (condition) params['query.term'] = condition;
    if (intervention) params['query.intr'] = intervention;
    if (sponsor) params['query.spons'] = sponsor;
    if (status) params['filter.overallStatus'] = status.toUpperCase();
    if (phase) params['filter.phase'] = phase.toUpperCase();

    const { data } = await axios.get(`${CT_BASE}/studies`, { params, timeout: 15000 });

    const studies = data.studies || [];
    const trials = studies.map(mapTrial);

    const result = {
      success: true,
      total: data.totalCount || trials.length,
      count: trials.length,
      filters_applied: { condition, intervention, sponsor, status, phase, limit: pageSize },
      trials,
      source: 'ClinicalTrials.gov'
    };

    cache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    const msg = err.response?.data || err.message;
    res.status(500).json({ success: false, error: String(msg) });
  }
});

module.exports = router;
