const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();
const cache = new NodeCache({ stdTTL: 1800 });

router.get('/', async (req, res) => {
  try {
    let { sponsor = 'Verve Therapeutics', status, limit = 20 } = req.query;
    const lim = Math.min(parseInt(limit)||20, 50);
    const cacheKey = `sponsor:${sponsor}:${status||''}:${lim}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const params = { 'query.lead': sponsor, pageSize: lim, 'fields': 'nctId,briefTitle,overallStatus,phase,conditions,startDate,completionDate,enrollmentCount' };
    if (status) params['filter.overallStatus'] = status;

    const { data } = await axios.get('https://clinicaltrials.gov/api/v2/studies', { params, timeout: 15000 });
    const studies = data.studies || [];

    const result = {
      success: true,
      sponsor,
      status_filter: status || 'all',
      total: data.totalCount,
      count: studies.length,
      trials: studies.map(s => {
        const p = s.protocolSection || {};
        return {
          nct_id: p.identificationModule?.nctId,
          title: p.identificationModule?.briefTitle,
          status: p.statusModule?.overallStatus,
          phase: p.designModule?.phases,
          conditions: p.conditionsModule?.conditions?.slice(0,3),
          start_date: p.statusModule?.startDateStruct?.date,
          completion_date: p.statusModule?.completionDateStruct?.date,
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
