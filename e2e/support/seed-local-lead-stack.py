# Synthetic accounts for the isolated E2E database hudhudnest_e2e. Nothing here is real data; the password is random per run and kept in /tmp only.
import json, os, secrets, subprocess, urllib.request, uuid, re, sys
API = 'http://localhost:5099/api'
conn = os.environ['ConnectionStrings__DefaultConnection']
pw = re.search(r'Password=([^;]*)', conn).group(1)
env = dict(os.environ, PGPASSWORD=pw)
def sql(q):
    return subprocess.run(['psql','-h','localhost','-U','postgres','-d','hudhudnest_e2e','-Atc',q],env=env,capture_output=True,text=True,check=True).stdout.strip()
def call(method, path, body=None, token=None):
    req = urllib.request.Request(API+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Content-Type':'application/json', **({'Authorization':'Bearer '+token} if token else {})})
    try:
        with urllib.request.urlopen(req) as r: raw=r.read(); return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]
password = 'E2e-' + secrets.token_urlsafe(14) + '!9a'
tag = uuid.uuid4().hex[:6]
def make(name, role):
    email = f'e2e-{name}-{tag}@example.test'
    st, body = call('POST','/auth/register',{'firstName':'E2E','lastName':name,'email':email,'password':password,'privacyPolicyAccepted':True,'privacyPolicyVersion':'2026-12-07','termsAccepted':True,'termsVersion':'2026-11-13'})
    assert st in (200,201), (st, body)
    sql(f"update \"Users\" set \"EmailConfirmed\"=true where \"Email\"='{email}'")
    uid = sql(f"select \"Id\" from \"Users\" where \"Email\"='{email}'")
    if role:
        sql(f"insert into \"UserRoles\"(\"UserId\",\"RoleId\") select '{uid}', \"Id\" from \"Roles\" where \"Name\"='{role}' on conflict do nothing")
    st, login = call('POST','/auth/login',{'email':email,'password':password})
    assert st==200, (st, login)
    token = login.get('accessToken') or login.get('token') or login.get('data',{}).get('accessToken')
    return {'email':email,'id':uid,'token':token}
admin = make('admin','Admin')
# re-login admin so the token carries the role
st, login = call('POST','/auth/login',{'email':admin['email'],'password':password}); admin['token']=login.get('accessToken') or login.get('token')
owner = make('owner','AgencyOwner')
other = make('other','AgencyOwner')
govs = sql("select \"Id\"||','||\"GovernorateId\" from \"Districts\" order by \"Id\" limit 1").split(',')
district, gov = int(govs[0]), int(govs[1])
for o,name in ((owner,'Alpha'),(other,'Bravo')):
    st, r = call('POST',f"/admin/users/{o['id']}/subscription/activate",{'tier':'basic','durationDays':30},admin['token']); assert st==200,(st,r)
    aid = str(uuid.uuid4())
    sql(f"insert into \"Agencies\"(\"Id\",\"Name\",\"Slug\",\"CountryCode\",\"OwnerUserId\",\"IsActive\",\"CreatedAt\",\"UpdatedAt\",\"IsDeleted\",\"GovernorateId\",\"DistrictId\") values ('{aid}','E2E {name} {tag}','e2e-{name.lower()}-{tag}','SY','{o['id']}',true,now(),now(),false,{gov},{district})")
    sql(f"update \"UserAccounts\" set \"AgencyId\"='{aid}',\"AgencyJoinedAt\"=now() where \"Id\"='{o['id']}'")
    o['agencyId']=aid
json.dump({'password':password,'admin':admin,'owner':owner,'other':other,'governorateId':gov,'districtId':district}, open('/tmp/e2e/accounts.json','w'))
print('ok', gov, district)
