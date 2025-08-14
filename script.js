// Floating particle generation
for(let i=0; i<30; i++) {
  const p = document.createElement('div');
  p.classList.add('particle');
  p.style.left = Math.random() * 100 + 'vw';
  p.style.animationDuration = 5 + Math.random() * 5 + 's';
  p.style.width = 3 + Math.random()*5 + 'px';
  p.style.height = p.style.width;
  document.body.appendChild(p);
}

// Login function
function login() {
  const user = document.getElementById('username').value;
  const pass = document.getElementById('password').value;
  if(user === 'admin' && pass === 'admin') {
    window.location.href = "kia1.html";
  } else {
    alert("Invalid username or password!");
  }
}