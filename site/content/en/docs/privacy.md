---
title: Privacy
description: What the Vignettes site measures and how long it keeps it.
navigation: false
---

This site counts its page views with Umami, hosted by Vignettes on its own server. For each page view, Umami records the address of the page, the origin of the site the visitor comes from, the browser, the operating system, the language, the country and the size of the screen.

This measure sets no cookie, serves only to know the traffic of the site and follows no one from one site to another. The data is kept for 25 months at most.

The site sets one cookie, `i18n_redirected`, which keeps the language of the site you read last, so that the address `vignettes.io` opens in that language. It is kept for one year.

In the playground, a presentation you open counts as one page view, without its title or the address of its slides. The site also counts these actions, once they have succeeded:

- inserting a slide, a component or an image, with the template of the slide, the name of the component or the source of the image (your file or the placeholder image), and how you insert it (toolbar, help, drop or paste); a component that comes from an extension is sent under the name “extension” alone;
- changing the arrangement of a slide in the “Layout” panel, saying whether you applied a proposal;
- opening the help, the icons or the outline;
- downloading the presentation or opening a file, with the format, `.md` or `.zip`;
- exporting, with the format, PDF or PowerPoint; the PDF export is counted when the view to print opens, even if you do not save the file afterwards;
- clicking “Write to us”.

With each action, Umami records the same information as with a page view, except the site you come from. None of this holds what you wrote: not the text, the title, or the name of a file, an image or a theme.

The “Playground” page saves in your browser the presentation you write there: the text, your editor settings and the origin of an opened archive (address of the studio, number of the space, name and version of the presentation) in `localStorage`, the images you add in IndexedDB. Neither the text nor these images are sent to Vignettes. The first time you add an image, the page asks your browser to keep this data even when the disk runs short of space, and some browsers then ask you. It stays in your browser until you clear the data of this site or the browser clears it itself.

When the presentation cites an image, a video, a sound or a web page by its full address, your browser requests that address from the site that hosts it, which also receives your IP address. When a frame, or a media placed by `:layout` other than an image of a common format, cites an address without the name of a site, or when you click a link of the presentation written this way, your browser requests it from Vignettes, which does not count it in its page views unless it is that of a page of the site.

For any question about your data, write to %contact%.
