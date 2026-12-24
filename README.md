# barisMarathon-web

My portfolio, live at https://baris.devopsdelisi.fun. The page is a marathon course: text is painted
on the road, a blue line marks the route, and runners follow it. Pull one out and another takes the slot.

- `cmd/portfolio/static/`: HTML, CSS and `race.js` (raw WebGL2, no libraries, no build step)
- `cmd/portfolio/main.go`: Go server with everything embedded; port 8080, `/healthz`

```bash
go run ./cmd/portfolio   # http://localhost:8080
go test ./...
```

The course is set in `index.html`: each block's `data-route` lists `y:x:spread` points (y and x as
fractions of the element height and window width, spread in px; `1+.2` means the bottom edge plus 20%
of the window height), with `data-route-m` for phones.

A push to `main` builds `ghcr.io/barismarathon/barismarathon-web:sha-<7>` and bumps the tag in
[devops-marathon-gitops](https://github.com/barisMarathon/devops-marathon-gitops). It needs the
`GITOPS_DEPLOY_KEY` secret.

Fonts: Anybody and Schibsted Grotesk, both under the SIL Open Font License.
