(function () {
  var saved = localStorage.getItem('zzu_theme')
  var theme = saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  document.documentElement.dataset.theme = theme
})()
