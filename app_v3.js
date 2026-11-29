// --- 1. INITIALIZE THREE.JS SCENE ---
let scene, camera, renderer, controls;
let brainGroup; 
let currentFocus = null; 

// Base Beige Color for environment matching style.css --bg-color
const BG_COLOR = 0xFDFBF7;
const CORAL_COLOR = new THREE.Color(0xE07A5F);

const defaultCamPos = { x: 5, y: 2.5, z: 5 };
const defaultTarget = { x: 0, y: -0.2, z: 0 };

const hotspots = {
    stem: { 
        pos: new THREE.Vector3(0.0, -0.7, 0.0), 
        el: null
    },
    cerebellum: { 
        pos: new THREE.Vector3(0.0, -0.5, 0.55), 
        el: null
    }
};

const shaderUniforms = {
    uFocusRegion: { value: 0 },
    uTime: { value: 0.0 }
};

function init3D() {
    const container = document.getElementById('canvas-container');
    if (!container) return;
    
    // Scene & Fog (Beige Aesthetic)
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(BG_COLOR, 0.06);

    // Camera
    camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(defaultCamPos.x, defaultCamPos.y, defaultCamPos.z);

    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setClearColor(BG_COLOR, 1);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);

    // Controls
    if (typeof THREE.OrbitControls === 'function') {
        controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
        controls.maxPolarAngle = Math.PI / 2 + 0.1; 
        controls.minDistance = 2.5;
        controls.maxDistance = 12;
        controls.target.set(defaultTarget.x, defaultTarget.y, defaultTarget.z);
    }

    // Clean Studio Lighting for the minimalist look
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight1.position.set(5, 8, 5);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0xffeadd, 0.5); // Warm fill
    dirLight2.position.set(-5, 3, -5);
    scene.add(dirLight2);

    loadBrainModel();

    window.addEventListener('resize', onWindowResize);
    
    // UI Event Listeners
    document.getElementById('btn-back').addEventListener('click', () => focusOnPart(null));
    document.getElementById('hotspot-stem').addEventListener('click', () => focusOnPart('stem'));
    document.getElementById('hotspot-cer').addEventListener('click', () => focusOnPart('cerebellum'));

    animate();
}

// --- 2. MODEL LOADING & SHADER INJECTION ---
function loadBrainModel() {
    if (typeof THREE.GLTFLoader !== 'function') return;
    const loader = new THREE.GLTFLoader();
    
    loader.load('models/brain.glb', (gltf) => {
        brainGroup = gltf.scene;
        scene.add(brainGroup);

        const box = new THREE.Box3().setFromObject(brainGroup);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        
        brainGroup.position.x = -center.x;
        brainGroup.position.y = -center.y - 0.2;
        brainGroup.position.z = -center.z;
        
        const maxDim = Math.max(size.x, size.y, size.z);
        const scaleFactor = maxDim > 0.0001 ? 3.0 / maxDim : 1.0;
        brainGroup.scale.set(scaleFactor, scaleFactor, scaleFactor);

        function applyGlowShader(mat) {
            if (!mat || mat.isShaderMaterial) return;
            
            // Clean bright base material for the beige aesthetic
            mat.color.setHex(0xe8e6e1); 
            mat.roughness = 0.5;
            mat.metalness = 0.1;

            mat.onBeforeCompile = (shader) => {
                shader.uniforms.uFocusRegion = shaderUniforms.uFocusRegion;
                shader.uniforms.uTime = shaderUniforms.uTime;
                
                shader.vertexShader = `
                    varying vec3 vCustomWorldPos;
                    ${shader.vertexShader}
                `.replace(
                    `#include <project_vertex>`,
                    `#include <project_vertex>
                    vCustomWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
                );
                
                shader.fragmentShader = `
                    uniform int uFocusRegion;
                    uniform float uTime;
                    varying vec3 vCustomWorldPos;
                    ${shader.fragmentShader}
                `.replace(
                    `#include <dithering_fragment>`,
                    `#include <dithering_fragment>
                    
                    float stemDist = distance(vCustomWorldPos, vec3(0.0, -0.7, 0.0));
                    float cerDist = distance(vCustomWorldPos, vec3(0.0, -0.5, 0.55));
                    
                    float stemGlow = smoothstep(0.7, 0.0, stemDist); 
                    float cerGlow = smoothstep(0.6, 0.0, cerDist);

                    vec3 highlightColor = vec3(0.0);
                    float glowIntensity = 0.0;
                    float pulse = 1.0 + sin(uTime * 6.0) * 0.15; // Subtle pulse

                    // Use Coral Color for highlights
                    if (uFocusRegion == 1) { 
                        highlightColor = vec3(0.88, 0.48, 0.37); // #E07A5F
                        glowIntensity = stemGlow * pulse;
                    } else if (uFocusRegion == 2) { 
                        highlightColor = vec3(0.88, 0.48, 0.37); 
                        glowIntensity = cerGlow * pulse;
                    }

                    gl_FragColor = vec4(mix(gl_FragColor.rgb, highlightColor, glowIntensity * 0.9), gl_FragColor.a);
                    `
                );
            };
        }

        brainGroup.traverse((child) => {
            if (child.isMesh && child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach(m => applyGlowShader(m));
                } else {
                    applyGlowShader(child.material);
                }
            }
        });
    });
}

function onWindowResize() {
    if (camera) {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
    }
    if (renderer) {
        renderer.setSize(window.innerWidth, window.innerHeight);
    }
}

// --- 3. 3D HOTSPOTS PROJECTION SYSTEM ---
const tempV = new THREE.Vector3();

function updateHotspotsProjection() {
    if (!brainGroup || !camera) return;

    for (const key in hotspots) {
        const h = hotspots[key];
        if (!h.el) {
            h.el = document.getElementById(key === 'stem' ? 'hotspot-stem' : 'hotspot-cer');
        }
        if (!h.el) continue;

        tempV.copy(h.pos);
        tempV.applyMatrix4(brainGroup.matrixWorld);
        tempV.project(camera);
        
        const x = (tempV.x * 0.5 + 0.5) * window.innerWidth;
        const y = (tempV.y * -0.5 + 0.5) * window.innerHeight;
        
        h.el.style.left = `${x}px`;
        h.el.style.top = `${y}px`;
        
        if (tempV.z > 1 || currentFocus !== null) {
            h.el.style.opacity = '0';
            h.el.style.pointerEvents = 'none';
        } else {
            h.el.style.opacity = '1';
            h.el.style.pointerEvents = 'auto';
        }
    }
}

// --- 4. ANIMATION LOOP ---
function animate() {
    requestAnimationFrame(animate);

    if (brainGroup && !currentFocus) {
        brainGroup.rotation.y += 0.0015;
    }

    shaderUniforms.uTime.value = performance.now() * 0.001;
    if (controls) controls.update();
    updateHotspotsProjection();

    if (renderer && scene && camera) {
        renderer.render(scene, camera);
    }
}

// --- 5. UI & CAMERA TRANSITIONS ---
function focusOnPart(partName) {
    if (currentFocus === partName) return;
    currentFocus = partName;

    // Trigger volumetric shader uniform
    if (partName === 'stem') shaderUniforms.uFocusRegion.value = 1;
    else if (partName === 'cerebellum') shaderUniforms.uFocusRegion.value = 2;
    else shaderUniforms.uFocusRegion.value = 0;

    // Handle UI Info Panel
    const infoSidebar = document.getElementById('info-panel');
    const contentStem = document.getElementById('content-stem');
    const contentCer = document.getElementById('content-cer');

    if (partName) {
        // Slide panel in
        infoSidebar.classList.remove('hidden');
        
        // Toggle content
        if (partName === 'stem') {
            contentStem.classList.add('active');
            contentCer.classList.remove('active');
        } else {
            contentStem.classList.remove('active');
            contentCer.classList.add('active');
        }
    } else {
        // Slide panel out
        infoSidebar.classList.add('hidden');
        setTimeout(() => {
            contentStem.classList.remove('active');
            contentCer.classList.remove('active');
        }, 400);
    }

    // Camera Animation
    let targetCamPos, targetLookAt;

    if (partName === 'stem') {
        targetCamPos = { x: 1.5, y: -0.5, z: 2.8 }; // Adjusted to leave room for side panel
        targetLookAt = { x: 0.8, y: -0.7, z: 0.0 };
    } 
    else if (partName === 'cerebellum') {
        targetCamPos = { x: -1.2, y: -0.1, z: 3.0 }; // Adjusted to leave room for side panel
        targetLookAt = { x: 0.8, y: -0.5, z: 0.55 };
    } 
    else {
        targetCamPos = defaultCamPos;
        targetLookAt = defaultTarget;
    }

    if (camera && typeof gsap !== 'undefined') {
        if (controls) controls.enabled = false;

        gsap.to(camera.position, {
            x: targetCamPos.x,
            y: targetCamPos.y,
            z: targetCamPos.z,
            duration: 1.8,
            ease: "power3.inOut",
            onUpdate: () => {
                if (controls) controls.target.lerp(new THREE.Vector3(targetLookAt.x, targetLookAt.y, targetLookAt.z), 0.1);
            },
            onComplete: () => {
                if (controls) {
                    controls.enabled = true;
                    controls.target.set(targetLookAt.x, targetLookAt.y, targetLookAt.z);
                }
            }
        });
    }
}

// --- 6. WEBSOCKET TELEMETRY INTEGRATION ---
let socket;

function initWebSocket() {
    const wsUri = window.location.host ? `ws://${window.location.host}` : 'ws://localhost:3000';
    socket = new WebSocket(wsUri);

    const dot = document.getElementById('connection-dot');
    const txt = document.getElementById('connection-text');

    socket.onmessage = (event) => {
        const msg = event.data;
        
        if (msg === "STATUS:CONNECTED") {
            if(dot) dot.classList.add('connected');
            if(txt) txt.innerText = "Arduino Active";
            return;
        } else if (msg === "STATUS:DISCONNECTED") {
            if(dot) dot.classList.remove('connected');
            if(txt) txt.innerText = "Disconnected";
            return;
        }

        try {
            const data = JSON.parse(msg);
            
            // Update UI Data values
            if (data.rawBrainStem !== undefined) {
                const el = document.getElementById('val-stem');
                if (el) el.innerText = data.rawBrainStem;
            }
            if (data.rawCerebellum !== undefined) {
                const el = document.getElementById('val-cer');
                if (el) el.innerText = data.rawCerebellum;
            }
            
            // Auto-focus based on physical sensor logic
            if (data.brainStem) focusOnPart('stem');
            else if (data.cerebellum) focusOnPart('cerebellum');
            else focusOnPart(null);
        } catch (e) {}
    };
    
    socket.onclose = () => { setTimeout(initWebSocket, 3000); };
}

// Keyboard shortcuts for testing without Arduino
window.addEventListener('keydown', (e) => {
    if (e.key === 'c' || e.key === 'C') focusOnPart('cerebellum');
    else if (e.key === 's' || e.key === 'S') focusOnPart('stem');
    else if (e.key === 'r' || e.key === 'R') focusOnPart(null);
});

// Bootstrap
function startApp() {
    init3D();
    initWebSocket();
}

if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', startApp);
} else {
    startApp();
}
