# Review notes: Pricing

- Page: https://example.com/pricing
- Exported: 2026-12-04T10:00:00Z
- Notes: 3 (1 exact, 1 text, 1 lost)

These notes were drawn on the page in the browser by a person reviewing it. Each one is a change to make. Find the element by its selector first, then by the selected text or nearby text. Where the status is lost or moved, the page has changed since the note was made, so check the match before editing.

## Note 1 of 3: drawing

> Make this button stand out

- Status: exact (found by its selector)
- Viewport: 1440 x 900 px at 2x, scrolled 1240 px
- Element: `<a>` link "Start free trial"
- Selector: `main section:nth-of-type(2) a.cta`
- Element path: `main > section:nth-of-type(2) > a.cta`
- Test attributes: `data-testid="pricing-cta"`
- Classes: `cta`
- Selected text: "Start free trial"
- Nearby text: "Pro plan · $12 a month"
- Marked: circled
- Placement: document
- Box (document px): x 612, y 1480, 216 x 48

## Note 2 of 3: highlight

> This claim needs a source.
> Link the study or cut the sentence.

- Status: text (found again by its quoted text)
- Viewport: 1440 x 900 px at 2x, scrolled 620 px
- Element: `<p>`
- Selector: `main > p.lead`
- Element path: `main > p.lead`
- Classes: `lead`
- Selected text: "Teams ship twice as fast"
- Nearby text: "Customers report that teams ship twice as fast after the first month."
- Marked: highlighted the selected text
- Placement: document
- Box (document px): x 240, y 700, 960 x 72

## Note 3 of 3: drawing

> Remove the old price here

- Status: lost (not found on the page; the box and texts below are from when the note was made)
- Viewport: 1280 x 800 px at 1x, scrolled 2310 px
- Element: `<div>` group "Legacy plan"
- Selector: `#plans [data-testid="legacy-price"]`
- Element path: `#plans > div:nth-of-type(3)`
- Test attributes: `data-testid="legacy-price"`, `data-plan="legacy"`
- Classes: `plan`, `plan--legacy`
- Selected text: "$9 a month"
- Nearby text: "Legacy plan · $9 a month"
- Marked: boxed; struck through
- Placement: scroller
- Box (document px): x 300, y 2480, 400 x 120

## Notes JSON

```json
{
  "format": "doodl.notes",
  "version": 1,
  "shapeVersion": 1,
  "page": {
    "url": "https://example.com/pricing",
    "title": "Pricing",
    "exportedAt": "2026-12-04T10:00:00Z"
  },
  "notes": [
    {
      "id": "n_8f2c",
      "kind": "drawing",
      "comment": "Make this button stand out",
      "createdAt": "2026-12-04T09:58:12Z",
      "viewport": {
        "width": 1440,
        "height": 900,
        "dpr": 2,
        "scrollY": 1240
      },
      "mode": "document",
      "target": {
        "selectors": [
          {
            "type": "CssSelector",
            "value": "main section:nth-of-type(2) a.cta"
          },
          {
            "type": "TextQuoteSelector",
            "exact": "Start free trial",
            "prefix": "Pro plan · $12 a month ",
            "suffix": " No card needed"
          }
        ],
        "fingerprint": "t:3a91c0",
        "box": {
          "x": 612,
          "y": 1480,
          "width": 216,
          "height": 48
        },
        "element": {
          "tag": "a",
          "role": "link",
          "name": "Start free trial",
          "path": "main > section:nth-of-type(2) > a.cta",
          "nearbyText": "Pro plan · $12 a month",
          "attributes": {
            "data-testid": "pricing-cta"
          },
          "classes": [
            "cta"
          ]
        }
      },
      "shapes": [
        {
          "id": "s_1",
          "type": "ellipse",
          "style": {
            "fill": "none",
            "stroke": "#E5484D",
            "strokeWidth": 3
          },
          "cx": 108,
          "cy": 24,
          "rx": 120,
          "ry": 34
        }
      ],
      "words": "Start free trial",
      "status": "exact"
    },
    {
      "id": "n_41d7",
      "kind": "highlight",
      "comment": "This claim needs a source.\nLink the study or cut the sentence.",
      "createdAt": "2026-12-04T09:59:40Z",
      "viewport": {
        "width": 1440,
        "height": 900,
        "dpr": 2,
        "scrollY": 620
      },
      "mode": "document",
      "target": {
        "selectors": [
          {
            "type": "CssSelector",
            "value": "main > p.lead"
          },
          {
            "type": "TextQuoteSelector",
            "exact": "Teams ship twice as fast",
            "prefix": "Customers report that ",
            "suffix": " after the first month."
          }
        ],
        "fingerprint": "t:77be12",
        "box": {
          "x": 240,
          "y": 700,
          "width": 960,
          "height": 72
        },
        "element": {
          "tag": "p",
          "path": "main > p.lead",
          "nearbyText": "Customers report that teams ship twice as fast after the first month.",
          "classes": [
            "lead"
          ]
        }
      },
      "shapes": [],
      "words": "Teams ship twice as fast",
      "status": "text"
    },
    {
      "id": "n_c09a",
      "kind": "drawing",
      "comment": "Remove the old price here",
      "createdAt": "2026-12-04T10:00:03Z",
      "viewport": {
        "width": 1280,
        "height": 800,
        "dpr": 1,
        "scrollY": 2310
      },
      "mode": "scroller",
      "target": {
        "selectors": [
          {
            "type": "CssSelector",
            "value": "#plans [data-testid=\"legacy-price\"]"
          },
          {
            "type": "TextQuoteSelector",
            "exact": "$9 a month"
          }
        ],
        "fingerprint": "t:d4e0a8",
        "box": {
          "x": 300,
          "y": 2480,
          "width": 400,
          "height": 120
        },
        "element": {
          "tag": "div",
          "role": "group",
          "name": "Legacy plan",
          "path": "#plans > div:nth-of-type(3)",
          "nearbyText": "Legacy plan · $9 a month",
          "attributes": {
            "data-testid": "legacy-price",
            "data-plan": "legacy"
          },
          "classes": [
            "plan",
            "plan--legacy"
          ]
        }
      },
      "shapes": [
        {
          "id": "s_2",
          "type": "rect",
          "style": {
            "fill": "none",
            "stroke": "#E5484D",
            "strokeWidth": 2
          },
          "x": 4,
          "y": 4,
          "width": 392,
          "height": 112
        },
        {
          "id": "s_3",
          "type": "freehand",
          "style": {
            "fill": "none",
            "stroke": "#E5484D",
            "strokeWidth": 3
          },
          "points": [
            {
              "x": 20,
              "y": 62
            },
            {
              "x": 200,
              "y": 58
            },
            {
              "x": 380,
              "y": 64
            }
          ],
          "closed": false
        }
      ],
      "words": "$9 a month",
      "status": "lost"
    }
  ]
}
```
