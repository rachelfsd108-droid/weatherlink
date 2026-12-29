// Opens the question named in the address, such as /tips#q2.
const asked = [...document.querySelectorAll('.ask details')];
asked.forEach((d, i) => { d.id = `q${i + 1}`; });
const wanted = document.getElementById(location.hash.slice(1));
if (wanted) { wanted.open = true; wanted.scrollIntoView(); }
