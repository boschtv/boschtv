# The website

https://boschtv.github.io/boschtv/, for people who have never used GitHub. Plain HTML, CSS and a little JavaScript.

```sh
cd website
npm ci
npm test        # builds into dist/ and checks every link inside the site
```

- `src/index.html` is the front page. The pages under `install/` are made from `docs/install/*.md`: change those, not the site.
- The version number comes from `docs/install/lg.json`, which every release updates.
- `public/img` holds real screens of the app, taken from the smart TV app with open films only. Never use pictures that
  show a real channel, club or film that is not free to use.
- A push to `main` publishes it (`.github/workflows/website.yml`), together with `lg.json`, which LG TVs read.
