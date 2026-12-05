"""Executed in the exact shipped Pyodide runtime by test-supply-engine.cjs."""
import unittest, itertools
class ForecastTests(unittest.TestCase):
 def test_aggregation_and_eligibility(self):
  y=np.array([0,0,12]*10,dtype=float)
  np.testing.assert_allclose(aggregated_demand(y,5),[4]*5)
  self.assertIn('ADIDA',forecast_candidates(y)[0])
  self.assertNotIn('ADIDA',forecast_candidates(np.zeros(16))[0])
  self.assertNotIn('ADIDA',forecast_candidates(np.ones(48))[0])
  self.assertNotIn('ADIDA',forecast_candidates(np.array([3,3,0,3,3]*4))[0])
  self.assertNotIn('Theta',forecast_candidates(np.ones(11))[0])
  np.testing.assert_allclose(prediction(np.ones(24)*9,6,'Theta'),9.,atol=.001)
 def test_repeating_year_with_partial_second_year(self):
  cycle=[42,38,34,29,26,27,32,38,48,62,77,91]
  history=(cycle*2)[:21]
  r=forecasting({'values':history,'horizon':3})
  self.assertEqual(r['model'],'Seasonal naive')
  self.assertEqual({m['Origins'] for m in r['validation']},{4})
  np.testing.assert_allclose([v['Forecast units'] for v in r['forecast']],cycle[9:])
  self.assertEqual(r['test'][0]['MAE'],0)
  changed=forecasting({'values':history[:-3]+[300,2,5],'horizon':3})
  self.assertEqual(r['validation'],changed['validation'])
 def test_constant(self):
  r=forecasting({'values':[10]*36,'horizon':3})
  self.assertTrue(all(abs(x['Forecast units']-10)<1e-5 for x in r['forecast']))
  self.assertEqual(r['test'][0]['MAE'],0)
 def test_holdout_does_not_select(self):
  values=[12,18,24,21,15,12]*6
  a=forecasting({'values':values,'horizon':3});b=forecasting({'values':values[:-3]+[999,999,999],'horizon':3})
  self.assertEqual(a['model'],b['model']);self.assertEqual(a['validation'],b['validation'])
 def test_long_history_horizon_and_ridge(self):
  y=[20+(i%12)*2+i//12 for i in range(96)]
  result=forecasting({'values':y,'horizon':12})
  self.assertEqual(len(result['testRows']),12)
  self.assertEqual(len(result['forecast']),12)
  self.assertTrue(all(r['Horizon']==12 for r in result['validation']))
  self.assertIn('Lagged ridge regression',[r['Model'] for r in result['validation']])
  changed=forecasting({'values':y[:-12]+[900]*12,'horizon':12})
  self.assertEqual(result['validation'],changed['validation'])
  self.assertEqual(result['model'],changed['model'])
 def test_ridge_constant(self):
  np.testing.assert_allclose(prediction(np.full(60,7.),24,'Lagged ridge regression'),7.)
 def test_minimum_history_long_horizon(self):
  result=forecasting({'values':[0,1,0,3,2,0,0,4],'horizon':24})
  self.assertEqual(len(result['forecast']),24)
  self.assertEqual(len(result['testRows']),1)
  self.assertNotIn('Lagged ridge regression',[r['Model'] for r in result['validation']])
 def test_zero(self):
  r=forecasting({'values':[0]*18,'horizon':4});self.assertIsNone(r['test'][0]['WAPE %'])
  self.assertTrue(all(x['Forecast units']==0 for x in r['forecast']))
 def test_short_rejected(self):
  with self.assertRaises(ValueError):forecasting({'values':[1,2],'horizon':3})
 def test_intermit(self):
  r=forecasting({'values':[0,0,8,0,0,0]*5,'horizon':12})
  self.assertTrue(all(math.isfinite(x['Forecast units']) and x['Forecast units']>=0 for x in r['forecast']))
 def test_bad_values(self):
  for a in [[-1]*10,[float('nan')]*10]:
   with self.assertRaises(ValueError):forecasting({'values':a})
class ClusterTests(unittest.TestCase):
 def rows(self):
  return [{'Customer':str(i),'Recency (days)':i%6+(2 if i<12 else 100),'Orders':50+i%6 if i<12 else 1+i%3,'Revenue':2000+i*10 if i<12 else 10+i} for i in range(24)]
 def test_repeatable(self):
  a=clustering({'rows':self.rows()});b=clustering({'rows':self.rows()})
  self.assertEqual(a['rows'],b['rows']);self.assertEqual(sum(x['Customers'] for x in a['summary']),24)
 def test_small(self):
  with self.assertRaises(ValueError):clustering({'rows':self.rows()[:5]})
 def test_identical(self):
  with self.assertRaises(ValueError):clustering({'rows':[{'Recency (days)':2,'Orders':1,'Revenue':30}]*20})
class PlanTests(unittest.TestCase):
 def item(self,**kw):
  return dict(item='A',location='W1',mean=10.,std=2.,lead=7.,leadStd=0.,stock=10.,cost=2.,moq=20,pack=10,capacity=None,onOrder=0,backorders=0,dueDays=None,priority=1,supplier='S',**kw)
 def options(self):return dict(service=95,reviewDays=7,days=28,budget=None,orderCost=50,holding=25,fillTarget=95)
 def test_formula(self):
  r=planning({'items':[self.item()],'options':self.options()})['review'][0]
  from scipy.stats import norm
  self.assertEqual(r['Safety stock'],math.ceil(norm.ppf(.95)*2*math.sqrt(14)))
  self.assertEqual(r['Order-up-to'],math.ceil(140+norm.ppf(.95)*2*math.sqrt(14)))
  self.assertEqual(r['Order units']%10,0)
 def test_balance_conservation(self):
  i=self.item();i.update(onOrder=30,dueDays=3,backorders=5)
  r=planning({'items':[i],'options':self.options()});final=r['schedule'][-1]
  self.assertAlmostEqual(final['Projected balance'],10-5+30+r['review'][0]['Order units']-28*10)
 def test_snapshot_precedes_demand_history(self):
  request={'items':[self.item(observations=0)],'options':self.options()}
  plan=planning(request)
  self.assertIn('Demand history needed',plan['review'][0]['Status'])
  self.assertEqual(plan['review'][0]['Order units'],0)
  self.assertEqual(plan['schedule'],[])
  with self.assertRaisesRegex(ValueError,'Resolve missing demand'):
   policy_review(request)
 def test_late_receipt_and_bridge(self):
  i=self.item();i.update(mean=10,std=0,lead=3,stock=0,onOrder=100,dueDays=20,pack=1,moq=0)
  p=planning({'items':[i],'options':self.options()})['review'][0]
  self.assertEqual((p['Order units'],p['First shortage day'],p['Order by day']),(100,1,0))
  self.assertIn('Expedite',p['Reason'])
  i.update(dueDays=5,stock=30)
  p=planning({'items':[i],'options':self.options()})['review'][0]
  self.assertEqual(p['Order units'],10)
  self.assertEqual(p['Reason'],'Prevent stockout')
  self.assertEqual(p['First shortage day'],15)  # Outside the 10-day protection period.
  i.update(dueDays=4)
  p=planning({'items':[i],'options':self.options()})['review'][0]
  self.assertEqual(p['Order units'],0)
  self.assertEqual(p['Status'],'Covered')
 def test_policy_orders_and_rounding(self):
  items=[self.item(),dict(self.item(),item='B',cost=8,std=9,unit='EA')]
  items[0]['unit']='EA'
  req=dict(items=items,options=self.options())
  compare=policy_review(req)
  for row,plan in zip(compare['rows'],compare['plan']['review']):
   self.assertEqual(row['Safety units'],plan['Safety stock'])
   self.assertEqual(row['Proposed order'],plan['Order units'])
   self.assertEqual(plan['Order units']%plan['Pack'],0)
  items[0]['unit']='KG'
  with self.assertRaises(ValueError):policy_review(req)
 def test_budget_discrete(self):
  a=self.item();b=self.item();b.update(item='B',cost=3,moq=30,pack=5,priority=2)
  opt=self.options();opt['budget']=101
  r=planning({'items':[a,b],'options':opt});q=[p['Order units'] for p in r['review']]
  self.assertLessEqual(r['spend'],101+1e-6)
  self.assertTrue(q[0]==0 or q[0]>=20);self.assertTrue(q[1]==0 or q[1]>=30)
  # Enumerate the tiny knapsack independently to verify the mixed-integer objective.
  unlimited=planning({'items':[a,b],'options':self.options()})['review'];caps=[p['Order units'] for p in unlimited]
  best=max((x/caps[0]+2*y/caps[1]) for x in range(0,caps[0]+1,10) for y in range(0,caps[1]+1,5) if (x==0 or x>=20) and (y==0 or y>=30) and 2*x+3*y<=101)
  self.assertAlmostEqual(q[0]/caps[0]+2*q[1]/caps[1],best)
 def test_zero_budget(self):
  o=self.options();o['budget']=0;r=planning({'items':[self.item()],'options':o})
  self.assertEqual(r['spend'],0);self.assertEqual(r['review'][0]['Order units'],0)
 def test_budget_requires_cost(self):
  i=self.item();i['cost']=None;o=self.options();o['budget']=100
  with self.assertRaises(ValueError):planning({'items':[i],'options':o})
 def test_capacity_below_moq(self):
  i=self.item();i['capacity']=10
  r=planning({'items':[i],'options':self.options()})['review'][0];self.assertEqual(r['Order units'],0);self.assertEqual(r['Status'],'Supplier capacity shortfall')
 def test_unknown_stock(self):
  i=self.item();i['stock']=None;r=planning({'items':[i],'options':self.options()})
  self.assertEqual(r['schedule'],[]);self.assertEqual(r['review'][0]['Status'],'Stock needed')
 def test_undated_receipt(self):
  i=self.item();i['onOrder']=20;r=planning({'items':[i],'options':self.options()})
  self.assertEqual(r['schedule'],[]);self.assertEqual(r['review'][0]['Order units'],0)
 def test_variable_lead(self):
  i=self.item();a=planning({'items':[i],'options':self.options()})['review'][0]['Safety stock'];i['leadStd']=3
  b=planning({'items':[i],'options':self.options()})['review'][0]['Safety stock'];self.assertGreater(b,a)
 def test_warehouse_separation(self):
  a=self.item();b=self.item();b.update(location='W2',stock=10000)
  r=planning({'items':[a,b],'options':self.options()})
  self.assertGreater(r['review'][0]['Order units'],0);self.assertEqual(r['review'][1]['Order units'],0)
 def test_safety_portfolio(self):
  a=self.item();a['std']=15;b=self.item();b.update(item='B',std=5,cost=4)
  r=safety_portfolio({'items':[a,b],'options':self.options()})
  self.assertGreaterEqual(r['achieved'],95-1e-6);self.assertTrue(all(x['Safety units']>=0 for x in r['rows']))
 def test_safety_cost_required(self):
  i=self.item();i['cost']=None
  with self.assertRaises(ValueError):safety_portfolio({'items':[i],'options':self.options()})
result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromModule(__import__('__main__')))
if not result.wasSuccessful():raise RuntimeError('Supply engine tests failed')
