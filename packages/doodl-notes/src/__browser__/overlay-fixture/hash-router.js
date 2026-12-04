// The hash router of hash.html: reads location.hash when this script runs and on hashchange, the way a hash router
// does. The route is everything after "#" (so a share link's "#doodl=" fragment left in it would spoil the route).
(function () {
  var views = {
    "/pricing": '<h1>Pricing</h1><div class="plan"><h3>Pro</h3><p>Pro plan, $12 a month</p><button class="cta" data-testid="pricing-cta">Start free trial</button></div>',
    "/about": "<h1>About Lumen</h1><p>We make reading calm.</p>",
  };
  function render() {
    var route = location.hash.slice(1) || "/pricing";
    window.__routed = route;
    document.getElementById("app").innerHTML = views[route] || "<h1>Not found</h1><p>No route " + route.slice(0, 40) + "</p>";
  }
  window.addEventListener("hashchange", render);
  render();
})();
