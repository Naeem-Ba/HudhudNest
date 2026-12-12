#!/usr/bin/env python3
"""
Seeds an ISOLATED local stack for e2e/services-journey.spec.ts: synthetic users, an approved provider with two offerings,
published properties (covered and uncovered governorates) and the accounts file the spec reads.

Never run it against Staging or Production: it writes users and properties straight into the database it is pointed at.

  python3 seed-local-services-stack.py --db hn_e2e --out /tmp/services-accounts.json \
      --privacy 2026-12-07 --terms 2026-11-13 [--api http://localhost:5199/api] [--redis-port 6380]

Needs: the API already running on that database (it seeds roles and lookups at start), `psql` reachable as the postgres user,
and the isolated Redis' port (registration is rate limited; the script flushes only that Redis between batches).
"""
import argparse, json, os, subprocess, urllib.request, urllib.error

ap = argparse.ArgumentParser()
ap.add_argument("--db", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--api", default="http://localhost:5199/api")
ap.add_argument("--privacy", required=True)
ap.add_argument("--terms", required=True)
ap.add_argument("--redis-port", type=int, default=0)
a = ap.parse_args()
PW = "Passw0rd!Strong#1"
USERS = ["admin", "owner", "provider", "cust", "other", "stranger"]


def call(m, p, t=None, b=None):
    r = urllib.request.Request(a.api + p, method=m, data=json.dumps(b).encode() if b is not None else None,
                               headers={"content-type": "application/json", **({"authorization": "Bearer " + t} if t else {})})
    try:
        x = urllib.request.urlopen(r); d = x.read().decode(); return x.status, (json.loads(d) if d else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]


def sql(q):
    open("/tmp/seed-services.sql", "w").write(q); os.chmod("/tmp/seed-services.sql", 0o644)
    r = subprocess.run(["su", "postgres", "-c", f"psql -d {a.db} -At -F '|' -f /tmp/seed-services.sql"], capture_output=True, text=True)
    if r.returncode: raise SystemExit(r.stderr)
    return r.stdout.strip()


def login(u): return call("POST", "/auth/login", None, {"email": u + "@example.test", "password": PW})


for i, u in enumerate(USERS):
    if login(u)[0] == 200: continue
    if a.redis_port and i % 4 == 3: subprocess.run(["redis-cli", "-p", str(a.redis_port), "FLUSHALL"], capture_output=True)
    s, r = call("POST", "/auth/register", None, {"firstName": u.capitalize(), "lastName": "Test", "email": u + "@example.test", "password": PW,
                "privacyPolicyAccepted": True, "privacyPolicyVersion": a.privacy, "consentSource": "Register",
                "termsAccepted": True, "termsVersion": a.terms, "language": "en"})
    print("register", u, s)
sql('update "Users" set "EmailConfirmed"=true;')
sql("""insert into "UserRoles" ("UserId","RoleId") select u."Id", r."Id" from "Users" u, "Roles" r
       where u."Email"='admin@example.test' and r."Name"='Admin' and not exists (select 1 from "UserRoles" x where x."UserId"=u."Id" and x."RoleId"=r."Id");""")

# --- provider (approved through the real onboarding flow) -------------------------------------------------------
if a.redis_port: subprocess.run(["redis-cli", "-p", str(a.redis_port), "FLUSHALL"], capture_output=True)   # sign-in is rate limited too
tok = {u: login(u)[1]["accessToken"] for u in USERS}
if call("GET", "/ServiceProviders/me", tok["provider"])[0] != 200:
    s, app = call("POST", "/ServiceProviderApplications", tok["provider"], {"applicantType": "Company", "displayName": "Verify Office", "contactName": "Samir",
        "contactEmail": "office@example.test", "contactPhone": "+963 11 555 1234", "categories": ["Verification", "Inspection"], "governorateIds": [1],
        "experience": "Ten years of property document checks in Damascus.", "companyName": "Verify LLC", "licenseNumber": "LIC-1", "termsAccepted": True})
    print("application", s)
    print("approve", call("POST", f"/admin/service-providers/applications/{app['id']}/approve", tok["admin"], {"approvedCategories": ["Verification", "Inspection"],
        "approvedGovernorateIds": [1], "verificationLevel": "BusinessVerified", "note": "ok"})[0])
    call("PUT", "/ServiceProviders/me", tok["provider"], {"displayName": "Verify Office", "bio": "Document checks", "contactEmail": "office@example.test", "contactPhone": "+963 11 555 1234"})
    call("POST", "/ServiceOfferings", tok["provider"], {"category": "Verification", "title": "Ownership document check", "description": "Deed and registry check", "estimatedDurationDays": 3})
    call("POST", "/ServiceOfferings", tok["provider"], {"category": "Inspection", "title": "Engineering inspection", "description": "Site inspection", "estimatedDurationDays": 2})

# --- properties (raw rows, generic fillers for the NOT NULL columns) -------------------------------------------------
owner = sql("""select u."Id" from "UserAccounts" u join "Users" x on x."Id"=u."Id" where x."Email"='owner@example.test';""")
cols = [c.split("|") for c in sql("""select column_name,data_type,column_default from information_schema.columns
        where table_name='Properties' and is_nullable='NO' and table_schema='public';""").split("\n")]


def make(pid, gov, title):
    if sql(f"""select count(*) from "Properties" where "Id"='{pid}';""") != "0": return
    over = {"Title": f"'{title}'", "Description": "'Test listing'", "Street": "'Street'", "City": "'Damascus'", "CountryCode": "'SY'", "ListingType": "'ForSale'",
            "CurrencyCode": "'USD'", "HeatingType": "'Unknown'", "Status": "'Available'", "Condition": "'GoodCondition'", "EnergyEfficiency": "'NotAvailable'",
            "IsPublished": "true", "OwnerId": f"'{owner}'", "Id": f"'{pid}'", "GovernorateId": str(gov)}
    names, vs = [], []
    for n, t, d in cols:
        if n == "SearchText": continue
        if n in over: names.append(n); vs.append(over[n]); continue
        if d: continue
        v = "false" if t == "boolean" else "0" if t in ("integer", "bigint", "smallint", "numeric") else "now()" if t.startswith("timestamp") else "gen_random_uuid()" if t == "uuid" else "'x'"
        names.append(n); vs.append(v)
    sql('insert into "Properties" (' + ",".join(f'"{n}"' for n in names) + ") values (" + ",".join(vs) + ");")
    sql(f'update "Properties" set "GovernorateId"={gov} where "Id"=\'{pid}\';')   # nullable column: not part of the filler loop


covered = []
for i in range(1, 41):   # one live request per property and service, so a few runs of the spec need a few dozen
    pid = f"{i:08x}-0000-4000-8000-000000000000"
    make(pid, 1, f"Covered test flat {i}"); covered.append(pid)
uncovered = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
make(uncovered, 3, "Uncovered test flat")
json.dump({"password": PW, "users": {u: u + "@example.test" for u in USERS}, "coveredProperties": covered, "uncoveredProperty": uncovered}, open(a.out, "w"), indent=2)
print("accounts file:", a.out)
