const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();
const cache = new NodeCache({ stdTTL: 900 });

router.get('/', async (req, res) => {
  try {
    let { condition, sponsor, days = 7, limit = 20 } = req.query;
    const lim = Math.min(parseInt(limit)||20, 50);
    const since = new Date(Date.now() - (parseInt(days)||7)*86400000).toISOString().split('T')[0];
    const cacheKey = `updates:${condition||''}:${sponsor||''}:${days}:${lim}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const params = { pageSize: lim, 'filter.lastUpdatePostDate': `RANGE[${since},MAX]`, 'fields': 'nctId,briefTitle,overallStatus,phase,leadSponsorName,lastUpdatePostDate,conditions' };
    if (condition) params['query.cond'] = condition;
    if (sponsor) params['query.lead'] = sponsor;

    const { data } = await axios.get('https://clinicaltrials.gov/api/v2/studies', { params, timeout: 15000 });
    const studies = data.studies || [];

    const result = {
      success: true,
      since_date: since,
      days,
      condition_filter: condition || 'all',
      sponsor_filter: sponsor || 'all',
      total: data.totalCount,
      count: studies.length,
      updated_trials: studies.map(s => {
        const p = s.protocolSection || {};
        return {
          nct_id: p.identificationModule?.nctId,
          title: p.identificationModule?.briefTitle,
          status: p.statusModule?.overallStatus,
          phase: p.designModule?.phases,
          sponsor: p.sponsorCollaboratorsModule?.leadSponsor?.name,
          conditions: p.conditionsModule?.conditions?.slice(0,2),
          last_updated: p.statusModule?.lastUpdatePostDateStruct?.date,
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
