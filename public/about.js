api('/api/climate').then(({ first }) => { if (first) $('since').textContent = `המדידות באתר נשמרות מאז ${shortDate(noon(first))}.${first.slice(0, 4)}.`; }).catch(() => {});
