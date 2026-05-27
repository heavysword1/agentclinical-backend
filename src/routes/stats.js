const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 });
const CT_BASE = 'https://clinicaltrials.gov/api/v2';

router.get('/', async (req, res) => {
  const { condition, group_by = 'status' } = req.query;
  if (!condition) return res.status(400).json({ success: false, error: 'condition is required (e.g. "alzheimer")' });

  const cacheKey = `stats:${condition}:${group_by}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    // Fetch a large page for aggregation
    const { data } = await axios.get(`${CT_BASE}/studies`, {
      params: { 'query.term': condition, pageSize: 1000, format: 'json' },
      timeout: 30000
    });

    const studies = data.studies || [];
    const totalCount = data.totalCount || studies.length;

    // Aggregate by status
    const byStatus = {};
    const byPhase = {};
    const bySponsor = {};

    for (const study of studies) {
      const proto = study.protocolSection || {};
      const statusMod = proto.statusModule || {};
      const designMod = proto.designModule || {};
      const sponsorMod = proto.sponsorCollaboratorsModule || {};

      const overallStatus = statusMod.overallStatus || 'UNKNOWN';
      const phases = designMod.phases || ['N/A'];
      const leadSponsor = (sponsorMod.leadSponsor || {}).name || 'Unknown';

      byStatus[overallStatus] = (byStatus[overallStatus] || 0) + 1;
      for (const p of phases) {
        byPhase[p] = (byPhase[p] || 0) + 1;
      }
      bySponsor[leadSponsor] = (bySponsor[leadSponsor] || 0) + 1;
    }

    // Sort sponsors and take top 10
    const topSponsors = Object.entries(bySponsor)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([name, count]) => ({ name, count }));

    // Sort status and phase
    const statusCounts = Object.entries(byStatus)
      .sort(([, a], [, b]) => b - a)
      .map(([status, count]) => ({ status, count }));

    const phaseCounts = Object.entries(byPhase)
      .sort(([, a], [, b]) => b - a)
      .map(([phase, count]) => ({ phase, count }));

    const result = {
      success: true,
      condition,
      total_trials: totalCount,
      sample_size: studies.length,
      by_status: statusCounts,
      by_phase: phaseCounts,
      top_sponsors: topSponsors,
      highlighted: {
        recruiting: byStatus['RECRUITING'] || 0,
        completed: byStatus['COMPLETED'] || 0,
        active_not_recruiting: byStatus['ACTIVE_NOT_RECRUITING'] || 0
      },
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
