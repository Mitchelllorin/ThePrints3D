# Teach store

Where prints go when a user turns on **Share fixed prints to teach the app**.
A Cloudflare Worker that writes each one to an R2 bucket you own.

**Not deployed.** Nothing is sent anywhere until all of these are done:

1. The Play listing's data safety form and the privacy policy say that users
   can choose to send fixed prints (picture of the print and the walls they
   fixed, no file names or text) to improve the app.
2. This Worker is deployed (`wrangler r2 bucket create theprints3d-teach`, then
   `wrangler deploy` from this folder).
3. The app is built with `VITE_TEACH_URL=https://theprints3d-teach.<you>.workers.dev`.
   Without it, the sharing switch does not even show.

Each user still has to turn sharing on themselves. It is off by default.

## Cost

R2 keeps the first 10 GB free each month, then about US$0.015 per GB a month.
A shared print is roughly 0.5 to 2 MB, so thousands of prints fit in the free
tier. Workers' free plan covers 100,000 requests a day.

## Pulling prints for retraining

```bash
# copy the bucket to a folder (rclone configured for R2, or wrangler per object)
rclone copy r2:theprints3d-teach/prints data/shared
python ops/train/corpus_import.py data/shared/*/*.json --out data/synth --repeat 20
```

Then follow "Retrain from real, corrected prints" in `ops/train/README.md`.
