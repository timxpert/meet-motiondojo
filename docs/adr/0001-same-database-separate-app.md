# Meet is a separate app on Connect's database

Meet has its own repo and Vercel project, so releasing it can't break Connect, but it reads accounts, enrolments, phases and lessons straight from Connect's Supabase project. Nothing is copied, so a ban or a phase change in Connect applies here at once. The cost: students sign in to Meet separately, because Connect keeps its session in its own site's storage.

After checking a member ID (or an emailed link, through Supabase), Meet sets its own signed cookie that holds only the account id. This keeps Supabase tokens out of the browser and lets pages be checked on the server. The role is looked up on every request.
