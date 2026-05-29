const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();
const cache = new NodeCache({ stdTTL: 1800 });

router.get('/', async (req, res) => {
  try {
    let { condition = 'familial hypercholesterolemia', status = 'RECRUITING', phase, limit = 20 } = req.query;
    const lim = Math.min(parseInt(limit)||20, 50);
    const cacheKey = `condition:${condition}:${status}:${phase||''}:${lim}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const params = { 'query.cond': condition, pageSize: lim, 'fields': 'nctId,briefTitle,overallStatus,phase,leadSponsorName,startDate,completionDate,enrollmentCount,interventions' };
    if (status) params['filter.overallStatus'] = status;
    if (phase) params['filter.phase'] = phase;

    const { data } = await axios.get('https://clinicaltrials.gov/api/v2/studies', { params, timeout: 15000 });
    const studies = data.studies || [];

    const result = {
      success: true,
      condition,
      status_filter: status,
      phase_filter: phase || 'all',
      total: data.totalCount,
      count: studies.length,
      trials: studies.map(s => {
        const p = s.protocolSection || {};
        const interventions = p.armsInterventionsModule?.interventions || [];
        return {
          nct_id: p.identificationModule?.nctId,
          title: p.identificationModule?.briefTitle,
          status: p.statusModule?.overallStatus,
          phase: p.designModule?.phases,
          sponsor: p.sponsorCollaboratorsModule?.leadSponsor?.name,
          interventions: interventions.slice(0,3).map(i => i.name),
          enrollment: p.designModule?.enrollmentInfo?.count,
          url: `https://clinicaltrials.gov/study/${p.identificationModule?.nctId}`
        };
      }),
      source: 'ClinicalTrials.gov'
    };
    cache.set(cacheKey, result);
    res.json(result);
  } catch(err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
