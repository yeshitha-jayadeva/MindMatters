// --- 1. INITIALIZE THREE.JS SCENE ---
let scene, camera, renderer, controls;
let brainGroup; // Group containing the currently loaded brain model
let brainContainer; // Container for scaling/rotating the model
let currentFocus = 'init'; // Initialize to 'init' so the very first trigger evaluates correctly
let currentTheme = 'cyberpunk'; // 'cyberpunk', 'medical', 'friendly'
let registeredFirstName = "User"; // Mock state for frontend
let isLoggedIn = false;
let guestBypass = false;
let currentAvatarHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                            <circle cx="12" cy="7" r="4"></circle>
                        </svg>`;

const defaultCamPos = { x: 0.0, y: 2.0, z: -6.0 }; // Front-Top perspective to see both hemispheres
const defaultTarget = { x: 0.0, y: 0.0, z: 0.0 }; // Perfectly centered

let targetCamPos = { ...defaultCamPos };
let targetLookAt = { ...defaultTarget };

// Sensor State Tracking Variables
let leftCovered = false;
let rightCovered = false;
let leftPending = null;
let rightPending = null;
let leftTimeout = null;
let rightTimeout = null;

// Brain region 3D hotspots coordinates
const hotspots = {
    stem: { pos: new THREE.Vector3(0.0, -0.7, 0.0), el: null },
    cerebellum: { pos: new THREE.Vector3(0.0, -0.5, 0.55), el: null },
    frontal: { pos: new THREE.Vector3(0.0, 0.5, -0.6), el: null },
    parietal: { pos: new THREE.Vector3(0.0, 0.8, 0.3), el: null },
    occipital: { pos: new THREE.Vector3(0.0, 0.2, 0.8), el: null },
    temporal: { pos: new THREE.Vector3(-0.5, -0.2, -0.1), el: null }
};

// Global uniforms for the injected volumetric highlights
const shaderUniforms = {
    uFocusRegion: { value: 0 },
    uTime: { value: 0.0 }
};
let nerveGroup;
let nerveMaterials = [];

function initNerves() {
    nerveGroup = new THREE.Group();
    scene.add(nerveGroup);

    const cerPos = hotspots.cerebellum.pos; // (-0.5, -0.6, 0.7)

    const targets = [
        hotspots.stem.pos,
        hotspots.frontal.pos,
        hotspots.parietal.pos,
        hotspots.occipital.pos,
        hotspots.temporal.pos
    ];

    targets.forEach(targetPos => {
        const midPoint = new THREE.Vector3().addVectors(cerPos, targetPos).multiplyScalar(0.5);
        midPoint.x -= 0.3; // Push left surface
        midPoint.y += 0.2; // Slight arc upwards

        const curve = new THREE.CatmullRomCurve3([
            cerPos,
            midPoint,
            targetPos
        ]);

        const points = curve.getPoints(50);
        const geometry = new THREE.BufferGeometry().setFromPoints(points);

        const material = new THREE.LineDashedMaterial({
            color: 0x00ffff,
            linewidth: 2,
            scale: 1,
            dashSize: 0.1,
            gapSize: 0.1,
            transparent: true,
            opacity: 0.8
        });

        const line = new THREE.Line(geometry, material);
        line.computeLineDistances();
        
        nerveGroup.add(line);
        nerveMaterials.push(material);
    });

    nerveGroup.visible = false;
}

function toggleNerves(isActive) {
    if (isActive) {
        focusOnPart('cerebellum');
        if (nerveGroup) nerveGroup.visible = true;
    } else {
        focusOnPart(null);
        if (nerveGroup) nerveGroup.visible = false;
    }
}

function init3D() {
    const container = document.getElementById('canvas-container');
    if (!container) return;
    
    // Scene & Fog
    scene = new THREE.Scene();
    initNerves(); // Initialize the electrical nerves system

    // Camera
    camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(defaultCamPos.x, defaultCamPos.y, defaultCamPos.z);

    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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
        
        controls.autoRotate = true;
        controls.autoRotateSpeed = 1.0;
    }

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight1.position.set(5, 5, 5);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0xa855f7, 0.8);
    dirLight2.position.set(-5, 3, -5);
    scene.add(dirLight2);

    // Load initial theme
    loadThemeModel('cyberpunk');

    // Event Listeners
    window.addEventListener('resize', onWindowResize);

    // --- Landing Page & Learning Path Transition Logic ---
    if (controls) controls.enabled = false; // Disable OrbitControls while on landing page

    const btnStart = document.getElementById('btn-start-exploring');
    const tabExplore = document.getElementById('tab-explore');
    const btnExploreNow = document.getElementById('btn-explore-now');

    // Smoothly opens the Learning Path view
    window.openLearningPath = function(e) {
        if (e) e.preventDefault();
        
        const landingPage = document.getElementById('landing-page');
        const appContainer = document.getElementById('app-container');
        const pathPage = document.getElementById('learning-path-page');
        const learnerHome = document.getElementById('learner-home-page');
        const settingsPage = document.getElementById('settings-page');

        if (controls) controls.enabled = false;

        // Hide other views
        if (landingPage) {
            landingPage.style.opacity = '0';
            landingPage.style.pointerEvents = 'none';
        }
        if (appContainer) {
            appContainer.style.opacity = '0';
            appContainer.style.pointerEvents = 'none';
        }
        if (learnerHome) {
            learnerHome.style.display = 'none';
            learnerHome.style.pointerEvents = 'none';
        }
        if (settingsPage) {
            settingsPage.style.display = 'none';
            settingsPage.style.pointerEvents = 'none';
        }
        const missionBar = document.getElementById('lesson-3d-mission-bar');
        if (missionBar) missionBar.style.display = 'none';

        if (pathPage) {
            pathPage.style.display = 'block';
            pathPage.style.pointerEvents = 'all';
        }

        setTimeout(() => {
            if (landingPage) landingPage.style.display = 'none';
            if (appContainer) {
                appContainer.style.display = 'none';
                appContainer.style.pointerEvents = 'none';
            }
            document.body.classList.remove('no-scroll');

            if (pathPage) {
                pathPage.style.display = 'block';
                pathPage.style.pointerEvents = 'all';
                void pathPage.offsetWidth; // Trigger reflow
                pathPage.style.opacity = '1';
                
                // Update Path Header Stats (Streak, XP, Level)
                if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
                if (typeof renderTrackNodes === 'function' && learningTracks[currentTrackKey]) {
                    renderTrackNodes(learningTracks[currentTrackKey]);
                }
            }
        }, 400);
    };

    // Smoothly opens the 3D Brain View (ALWAYS starts at the full reseted brain view!)
    window.open3DApp = function(targetRegion) {
        const landingPage = document.getElementById('landing-page');
        const appContainer = document.getElementById('app-container');
        const pathPage = document.getElementById('learning-path-page');

        if (landingPage) {
            landingPage.style.opacity = '0';
            landingPage.style.pointerEvents = 'none';
        }
        if (pathPage) {
            pathPage.style.opacity = '0';
            pathPage.style.pointerEvents = 'none';
        }

        setTimeout(() => {
            if (landingPage) landingPage.style.display = 'none';
            if (pathPage) pathPage.style.display = 'none';
            document.body.classList.add('no-scroll');

            if (appContainer) {
                appContainer.style.display = 'block';
                appContainer.style.pointerEvents = 'all';
                void appContainer.offsetWidth;
                appContainer.style.opacity = '1';

                if (controls) controls.enabled = true;
                onWindowResize();

                // ALWAYS reset to the full, complete brain view when opening 3D
                if (typeof window.resetFullBrainView === 'function') {
                    window.resetFullBrainView();
                } else if (typeof focusOnPart === 'function') {
                    focusOnPart(null, true);
                }
            }
        }, 400);
    };

    // Wire up landing page exploration triggers to open Learning Path
    if (btnStart) btnStart.addEventListener('click', window.openLearningPath);
    if (tabExplore) tabExplore.addEventListener('click', window.openLearningPath);
    if (btnExploreNow) btnExploreNow.addEventListener('click', window.openLearningPath);

    // Wire up Learning Path header actions
    const btnBackPath = document.getElementById('btn-back-from-path');
    if (btnBackPath) {
        btnBackPath.addEventListener('click', () => {
            const pathPage = document.getElementById('learning-path-page');
            const landingPage = document.getElementById('landing-page');
            if (pathPage && landingPage) {
                pathPage.style.opacity = '0';
                pathPage.style.pointerEvents = 'none';
                setTimeout(() => {
                    pathPage.style.display = 'none';
                    landingPage.style.display = 'flex';
                    landingPage.style.pointerEvents = 'all';
                    void landingPage.offsetWidth;
                    landingPage.style.opacity = '1';
                }, 400);
            }
        });
    }

    const btnOpen3DFromPath = document.getElementById('btn-open-3d-from-path');
    if (btnOpen3DFromPath) {
        btnOpen3DFromPath.addEventListener('click', () => {
            activeLesson3DUnit = null;
            const backBtn = document.getElementById('btn-back-to-path');
            if (backBtn) {
                backBtn.innerHTML = `📚 Back to Lessons`;
                backBtn.title = `Return to Learning Path`;
            }
            window.open3DApp(null);
        });
    }

    const btnBackToPath = document.getElementById('btn-back-to-path');
    if (btnBackToPath) {
        btnBackToPath.addEventListener('click', () => {
            if (typeof window.returnToLessonsFrom3D === 'function') {
                window.returnToLessonsFrom3D();
            } else {
                window.openLearningPath();
            }
        });
    }
    
    const btnBack = document.getElementById('btn-back-home');
    if (btnBack) {
        btnBack.addEventListener('click', () => {
            const landingPage = document.getElementById('landing-page');
            const appContainer = document.getElementById('app-container');
            const pathPage = document.getElementById('learning-path-page');
            
            if (appContainer) {
                appContainer.style.opacity = '0';
                if (controls) controls.enabled = false;
                
                setTimeout(() => {
                    appContainer.style.display = 'none';
                    if (pathPage) pathPage.style.display = 'none';
                    document.body.classList.remove('no-scroll');
                    
                    if (landingPage) {
                        landingPage.style.display = 'flex';
                        landingPage.style.pointerEvents = 'all';
                        void landingPage.offsetWidth;
                        landingPage.style.opacity = '1';
                        landingPage.style.transform = 'translateY(0)';
                    }
                }, 400);
            }
        });
    }

    // --- Auth Modal Logic ---
    const btnLogin = document.getElementById('btn-login');
    const btnGetStarted = document.getElementById('btn-get-started');
    const authModal = document.getElementById('auth-modal');
    const closeAuthModal = document.getElementById('close-auth-modal');
    
    // Form Toggle Logic
    const linkToSignup = document.getElementById('link-to-signup');
    const linkToLogin = document.getElementById('link-to-login');
    const loginForm = document.getElementById('login-form');
    const signupForm = document.getElementById('signup-form');
    const authModalTitle = document.getElementById('auth-modal-title');
    const authModalDesc = document.getElementById('auth-modal-desc');
    const userWelcome = document.getElementById('user-welcome');
    
    const lockViews = () => {
        document.getElementById('view-progress')?.classList.add('locked-state');
        document.getElementById('view-achievements')?.classList.add('locked-state');
        document.querySelector('.settings-main-area')?.classList.add('locked-state');
        
        const progressOverlay = document.getElementById('progress-locked-overlay');
        const settingsOverlay = document.getElementById('settings-locked-overlay');
        const achievementsOverlay = document.getElementById('achievements-locked-overlay');
        
        if (progressOverlay) progressOverlay.style.display = 'flex';
        if (settingsOverlay) settingsOverlay.style.display = 'flex';
        if (achievementsOverlay) achievementsOverlay.style.display = 'flex';
    };

    const unlockViews = () => {
        document.getElementById('view-progress')?.classList.remove('locked-state');
        document.getElementById('view-achievements')?.classList.remove('locked-state');
        document.querySelector('.settings-main-area')?.classList.remove('locked-state');
        
        const progressOverlay = document.getElementById('progress-locked-overlay');
        const settingsOverlay = document.getElementById('settings-locked-overlay');
        const achievementsOverlay = document.getElementById('achievements-locked-overlay');
        
        if (progressOverlay) progressOverlay.style.display = 'none';
        if (settingsOverlay) settingsOverlay.style.display = 'none';
        if (achievementsOverlay) achievementsOverlay.style.display = 'none';
    };

    // Initialize locked state on load
    lockViews();

    const showSignup = () => {
        if (loginForm && signupForm) {
            loginForm.style.display = 'none';
            signupForm.style.display = 'flex';
            authModalTitle.innerText = 'Create an Account';
            authModalDesc.innerText = 'Join MindMatters and start learning today.';
        }
    };

    const showLogin = () => {
        if (loginForm && signupForm) {
            signupForm.style.display = 'none';
            loginForm.style.display = 'flex';
            authModalTitle.innerText = 'Welcome Back';
            authModalDesc.innerText = 'Enter your details to access your account.';
        }
    };

    if (linkToSignup) {
        linkToSignup.addEventListener('click', (e) => {
            e.preventDefault();
            showSignup();
        });
    }

    if (linkToLogin) {
        linkToLogin.addEventListener('click', (e) => {
            e.preventDefault();
            showLogin();
        });
    }

    if (signupForm) {
        signupForm.addEventListener('submit', (e) => {
            e.preventDefault(); // Prevent page reload
            
            // Capture the first name from the input field
            const firstNameInput = document.getElementById('signup-first');
            if (firstNameInput && firstNameInput.value.trim() !== '') {
                registeredFirstName = firstNameInput.value.trim();
            }
            
            alert('Account created successfully! Please log in with your new credentials.');
            signupForm.reset(); // Clear the form
            showLogin(); // Switch to the login tab
        });
    }

    if (loginForm) {
        loginForm.addEventListener('submit', (e) => {
            e.preventDefault();
            
            // Extract first name if logging in directly without signing up
            if (registeredFirstName === "User") {
                const loginEmail = document.getElementById('login-username');
                if (loginEmail && loginEmail.value.includes('@')) {
                    const namePart = loginEmail.value.split('@')[0];
                    registeredFirstName = namePart.charAt(0).toUpperCase() + namePart.slice(1);
                } else if (loginEmail && loginEmail.value.trim() !== '') {
                    registeredFirstName = loginEmail.value.trim();
                }
            }
            
            // Close the modal
            authModal.classList.remove('show');
            
            isLoggedIn = true;
            guestBypass = false;
            if (typeof loadUserProgress === 'function') loadUserProgress();
            
            unlockViews();
            if (typeof unlockBadge === 'function') unlockBadge('7-day-streak');
            
            // Resume quiz if they were interrupted
            if (window.tempQuizDifficulty) {
                const quizModal = document.getElementById('quiz-modal');
                if (quizModal) quizModal.classList.add('show');
                
                loadQuizDifficulty(window.tempQuizDifficulty);
                window.tempQuizDifficulty = null; // Clear it
            }

            // If a lesson was clicked before logging in, proceed into it now
            if (window.pendingLessonUnit) {
                if (typeof launchHubDirectly === 'function') {
                    launchHubDirectly(window.pendingLessonUnit);
                }
                window.pendingLessonUnit = null;
            }

            if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
            if (typeof renderTrackNodes === 'function' && learningTracks[currentTrackKey]) {
                renderTrackNodes(learningTracks[currentTrackKey]);
            }

            // Update the UI
            if (btnLogin) btnLogin.style.display = 'none';
            if (btnGetStarted) btnGetStarted.style.display = 'none';
            
            const userProfile = document.getElementById('user-profile');
            if (userWelcome && userProfile) {
                userWelcome.innerText = `Welcome, ${registeredFirstName}`;
                userProfile.style.display = 'flex';
                
                // Sync name with settings page
                const settingsFirst = document.getElementById('settings-first');
                if (settingsFirst) settingsFirst.value = registeredFirstName;
                const settingsEmail = document.getElementById('settings-email');
                const loginEmailInput = document.getElementById('login-username');
                if (settingsEmail && loginEmailInput) settingsEmail.value = loginEmailInput.value;
            }
            
            // Optional: reset login form
            loginForm.reset();
        });
    }

    // --- Dropdown & Settings Logic ---
    const btnSignOut = document.getElementById('btn-signout');
    const btnSettings = document.getElementById('btn-settings');
    const btnBackDashboard = document.getElementById('btn-back-dashboard');
    const settingsPage = document.getElementById('settings-page');
    const landingPageEl = document.getElementById('landing-page');

    if (btnSignOut) {
        btnSignOut.addEventListener('click', (e) => {
            e.preventDefault();
            isLoggedIn = false;
            guestBypass = false;
            userStreak = 0;
            currentXP = 0;
            currentLevel = 1;
            userKeys = 13;
            userHearts = 10;
            userUnitProgress = {};
            guestUnitProgress = {};
            if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
            if (typeof renderTrackNodes === 'function' && learningTracks[currentTrackKey]) {
                renderTrackNodes(learningTracks[currentTrackKey]);
            }
            lockViews();
            
            const userProfile = document.getElementById('user-profile');
            if (userProfile) userProfile.style.display = 'none';
            if (btnLogin) btnLogin.style.display = 'inline-block';
            if (btnGetStarted) btnGetStarted.style.display = 'inline-block';
            registeredFirstName = "User"; // reset mock state
            
            // Revert avatar to default
            currentAvatarHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                                    <circle cx="12" cy="7" r="4"></circle>
                                </svg>`;
            const navProfileIcon = document.getElementById('nav-profile-icon');
            if (navProfileIcon) navProfileIcon.innerHTML = currentAvatarHtml;
        });
    }

    if (btnSettings && settingsPage && landingPageEl) {
        btnSettings.addEventListener('click', (e) => {
            e.preventDefault();
            
            // Fade out Landing Page
            landingPageEl.style.opacity = '0';
            
            setTimeout(() => {
                landingPageEl.style.display = 'none';
                
                // Show Settings Page
                settingsPage.style.display = 'block';
                void settingsPage.offsetWidth; // trigger reflow
                settingsPage.style.opacity = '1';
                
                // Scroll to top
                window.scrollTo(0,0);
            }, 400);
        });
    }

    const btnSaveSettings = document.getElementById('btn-save-settings');
    const settingsFirst = document.getElementById('settings-first');
    const learnerWelcomeText = document.getElementById('learner-welcome-text');
    const uploadAvatarInput = document.getElementById('upload-avatar');
    const uploadFileName = document.getElementById('upload-file-name');
    let pendingAvatarHtml = null;

    // Handle File Upload Preview
    if (uploadAvatarInput) {
        uploadAvatarInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                uploadFileName.innerText = file.name;
                const reader = new FileReader();
                reader.onload = function(event) {
                    pendingAvatarHtml = `<img src="${event.target.result}" alt="Profile">`;
                    // Uncheck presets
                    const radios = document.querySelectorAll('.avatar-option input[type="radio"]');
                    radios.forEach(r => r.checked = false);
                    if (window.gameStats) window.gameStats.profileUploaded = true;
                    if (typeof addXP === 'function') addXP(30, 'Uploaded Profile Picture');
                };
                reader.readAsDataURL(file);
            }
        });
    }

    // Handle Preset Selection
    const avatarRadios = document.querySelectorAll('.avatar-option input[type="radio"]');
    avatarRadios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            if (e.target.checked) {
                const preview = e.target.nextElementSibling;
                pendingAvatarHtml = preview.outerHTML; // Copy the preset HTML (emoji + gradient)
                uploadFileName.innerText = 'No file chosen';
                if (uploadAvatarInput) uploadAvatarInput.value = '';
            }
        });
    });

    if (btnSaveSettings && settingsFirst) {
        btnSaveSettings.addEventListener('click', (e) => {
            e.preventDefault();
            
            // Extract the new first name from the input field
            const newName = settingsFirst.value.trim();
            if (newName) {
                registeredFirstName = newName;
                
                // Update the navbar welcome text
                if (userWelcome) {
                    userWelcome.innerText = `Welcome, ${registeredFirstName}`;
                }
                
                // Update the Learner Home welcome text
                if (learnerWelcomeText) {
                    learnerWelcomeText.innerText = `Welcome back, ${registeredFirstName}! Track your progress below.`;
                }
            }

            // Apply pending avatar if logged in
            if (isLoggedIn && pendingAvatarHtml) {
                currentAvatarHtml = pendingAvatarHtml;
                const navProfileIcon = document.getElementById('nav-profile-icon');
                if (navProfileIcon) {
                    navProfileIcon.innerHTML = currentAvatarHtml;
                    // Reset sizing inside nav icon if it's a preset
                    const innerPreview = navProfileIcon.querySelector('.avatar-preview');
                    if (innerPreview) {
                        innerPreview.style.width = '28px';
                        innerPreview.style.height = '28px';
                        innerPreview.style.fontSize = '1rem';
                        innerPreview.style.border = 'none';
                        innerPreview.style.filter = 'none';
                    }
                }
            }
            
            // Visual feedback
            const originalText = btnSaveSettings.innerText;
            btnSaveSettings.innerText = 'Saved!';
            btnSaveSettings.style.background = '#10b981'; // Green color for success
            if (window.gameStats) window.gameStats.settingsSaved = true;
            if (typeof addXP === 'function') addXP(20, 'Updated Account Settings');
            
            setTimeout(() => {
                btnSaveSettings.innerText = originalText;
                btnSaveSettings.style.background = ''; // Revert to default
            }, 2000);
        });
    }

    // --- Settings Tab Switching ---
    const tabAccount = document.getElementById('tab-account');
    const tabAppearance = document.getElementById('tab-appearance');
    const viewAccount = document.getElementById('view-account');
    const viewAppearance = document.getElementById('view-appearance');

    if (tabAccount && tabAppearance) {
        tabAccount.addEventListener('click', () => {
            tabAccount.classList.add('active');
            tabAppearance.classList.remove('active');
            viewAccount.style.display = 'block';
            viewAppearance.style.display = 'none';
        });
        tabAppearance.addEventListener('click', () => {
            tabAppearance.classList.add('active');
            tabAccount.classList.remove('active');
            viewAppearance.style.display = 'block';
            viewAccount.style.display = 'none';
        });
    }

    if (btnBackDashboard && settingsPage && landingPageEl) {
        btnBackDashboard.addEventListener('click', (e) => {
            e.preventDefault();
            
            // Fade out Settings Page
            settingsPage.style.opacity = '0';
            
            setTimeout(() => {
                settingsPage.style.display = 'none';
                
                // Show Landing Page
                landingPageEl.style.display = 'flex';
                void landingPageEl.offsetWidth; // trigger reflow
                landingPageEl.style.opacity = '1';
            }, 400);
        });
    }

    // --- Learner Home Logic ---
    const navBtnAchievements = document.getElementById('nav-btn-achievements');
    const navBtnProgress = document.getElementById('nav-btn-progress');
    const btnBackFromLearner = document.getElementById('btn-back-from-learner');
    const learnerHomePage = document.getElementById('learner-home-page');
    
    const viewAchievements = document.getElementById('view-achievements');
    const viewProgress = document.getElementById('view-progress');

    const openLearnerHome = (targetTab) => {
        if (!learnerHomePage || !landingPageEl) return;
        
        if (targetTab === 'achievements') {
            if (viewAchievements) viewAchievements.style.display = 'block';
            if (viewProgress) viewProgress.style.display = 'none';
        } else {
            if (viewProgress) viewProgress.style.display = 'block';
            if (viewAchievements) viewAchievements.style.display = 'none';
        }

        // Fade out Landing Page
        landingPageEl.style.opacity = '0';
        
        setTimeout(() => {
            landingPageEl.style.display = 'none';
            
            // Show Learner Home
            learnerHomePage.style.display = 'block';
            void learnerHomePage.offsetWidth; // trigger reflow
            learnerHomePage.style.opacity = '1';
            
            window.scrollTo(0,0);
        }, 400);
    };

    if (navBtnAchievements) {
        navBtnAchievements.addEventListener('click', (e) => {
            e.preventDefault();
            openLearnerHome('achievements');
        });
    }

    if (navBtnProgress) {
        navBtnProgress.addEventListener('click', (e) => {
            e.preventDefault();
            openLearnerHome('progress');
        });
    }

    if (btnBackFromLearner && learnerHomePage && landingPageEl) {
        btnBackFromLearner.addEventListener('click', (e) => {
            e.preventDefault();
            
            // Fade out Learner Home
            learnerHomePage.style.opacity = '0';
            
            setTimeout(() => {
                learnerHomePage.style.display = 'none';
                
                // Show Landing Page
                landingPageEl.style.display = 'flex';
                void landingPageEl.offsetWidth; // trigger reflow
                landingPageEl.style.opacity = '1';
            }, 400);
        });
    }

    if (btnLogin && authModal) {
        btnLogin.addEventListener('click', (e) => {
            e.preventDefault();
            showLogin(); // Default to login tab
            authModal.classList.add('show');
        });
    }

    if (btnGetStarted && authModal) {
        btnGetStarted.addEventListener('click', (e) => {
            e.preventDefault();
            showSignup(); // Default to signup tab
            authModal.classList.add('show');
        });
    }

    if (closeAuthModal && authModal) {
        closeAuthModal.addEventListener('click', () => {
            authModal.classList.remove('show');
        });
    }

    // Close modal if clicking outside the box
    if (authModal) {
        authModal.addEventListener('click', (e) => {
            if (e.target === authModal) {
                authModal.classList.remove('show');
            }
        });
    }
    // -------------------------------------

    // Animate loop
    animate();
}

// --- 2. DYNAMIC MODEL LOADING & VOLUMETRIC HIGHLIGHT SHADER ---
function loadThemeModel(themeName) {
    // Temporarily use the safe base model since internet models were corrupted
    let modelFile = 'models/brain.glb'; 
    
    const loaderEl = document.getElementById('loader-overlay');
    if (loaderEl) loaderEl.style.opacity = '1';

    if (typeof THREE.GLTFLoader !== 'function') return;
    const loader = new THREE.GLTFLoader();
    
    loader.load(modelFile, (gltf) => {
        // Remove old model if it exists
        if (brainContainer) {
            scene.remove(brainContainer);
        } else {
            brainContainer = new THREE.Group();
        }

        brainGroup = gltf.scene;
        brainContainer.add(brainGroup);
        scene.add(brainContainer);

        // Auto-scale and center the newly loaded model
        const box = new THREE.Box3().setFromObject(brainGroup);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        
        // Offset the geometry to perfectly center it within the container
        brainGroup.position.x = -center.x;
        brainGroup.position.y = -center.y - 0.2;
        brainGroup.position.z = -center.z;
        
        // Scale the container so the pivot remains at the center
        const maxDim = Math.max(size.x, size.y, size.z);
        const scaleFactor = maxDim > 0.0001 ? 3.0 / maxDim : 1.0;
        brainContainer.scale.set(scaleFactor, scaleFactor, scaleFactor);

        // Failsafe Shader Injector
        function applyGlowShader(mat) {
            if (!mat || mat.isShaderMaterial) return;

            // Force solid material for spatial colorization
            mat.wireframe = false;
            mat.transparent = false;
            mat.opacity = 1.0;
            
            // Realistic fleshy organ material properties
            mat.roughness = 0.3;
            mat.metalness = 0.15;
            mat.flatShading = false;
            mat.needsUpdate = true;

            mat.onBeforeCompile = (shader) => {
                shader.uniforms.uFocusRegion = shaderUniforms.uFocusRegion;
                shader.uniforms.uTime = shaderUniforms.uTime;
                
                // Use a safe injection point that exists in ALL standard Three.js materials
                shader.vertexShader = `
                    varying vec3 vCustomWorldPos;
                    varying vec3 vAnatomicalColor; // Pass color to fragment shader
                    ${shader.vertexShader}
                `.replace(
                    `#include <project_vertex>`,
                    `#include <project_vertex>
                    vCustomWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                    
                    // --- OPTIMIZED Multi-Color Anatomical Spatial Shader (Vertex-Based) ---
                    vec3 frontalCenter = vec3(0.0, 0.6, 0.8);
                    vec3 parietalCenter = vec3(0.0, 1.0, -0.2);
                    vec3 occipitalCenter = vec3(0.0, 0.3, -1.0);
                    vec3 temporalCenterL = vec3(0.8, 0.2, 0.1);
                    vec3 temporalCenterR = vec3(-0.8, 0.2, 0.1);
                    vec3 cerebellumCenter = vec3(0.0, -0.4, -0.7);
                    vec3 stemCenter = vec3(0.0, -0.6, -0.1);

                    // Weights based on steep inverse distance for distinct borders
                    float sharpness = 12.0;
                    float wFrontal = 1.0 / (pow(distance(vCustomWorldPos, frontalCenter), sharpness) + 0.001);
                    float wParietal = 1.0 / (pow(distance(vCustomWorldPos, parietalCenter), sharpness) + 0.001);
                    float wOccipital = 1.0 / (pow(distance(vCustomWorldPos, occipitalCenter), sharpness) + 0.001);
                    float wTemporal = 1.0 / (pow(min(distance(vCustomWorldPos, temporalCenterL), distance(vCustomWorldPos, temporalCenterR)), sharpness) + 0.001);
                    float wCerebellum = 1.0 / (pow(distance(vCustomWorldPos, cerebellumCenter), sharpness) + 0.001);
                    float wStem = 1.0 / (pow(distance(vCustomWorldPos, stemCenter), sharpness) + 0.001);

                    float totalWeight = wFrontal + wParietal + wOccipital + wTemporal + wCerebellum + wStem;

                    // Extremely realistic colors matching the anatomical reference
                    vec3 frontalColor = vec3(0.92, 0.27, 0.73);      // Magenta/Pink
                    vec3 parietalColor = vec3(0.47, 0.84, 0.56);     // Light Green
                    vec3 occipitalColor = vec3(0.42, 0.31, 0.60);    // Purple
                    vec3 temporalColor = vec3(0.40, 0.76, 0.85);     // Light Blue
                    vec3 cerebellumColor = vec3(0.60, 0.35, 0.35);   // Fleshy Red/Brown
                    vec3 stemColor = vec3(0.75, 0.65, 0.55);         // Fleshy Tan

                    vAnatomicalColor = (
                        frontalColor * wFrontal +
                        parietalColor * wParietal +
                        occipitalColor * wOccipital +
                        temporalColor * wTemporal +
                        cerebellumColor * wCerebellum +
                        stemColor * wStem
                    ) / totalWeight;`
                );
                
                shader.fragmentShader = `
                    uniform int uFocusRegion;
                    uniform float uTime;
                    varying vec3 vCustomWorldPos;
                    varying vec3 vAnatomicalColor;
                    ${shader.fragmentShader}
                `.replace(
                    `#include <dithering_fragment>`,
                    `#include <dithering_fragment>
                    
                    // Apply the pre-calculated multi-color base (Zero GPU strain)
                    gl_FragColor = vec4(gl_FragColor.rgb * vAnatomicalColor * 1.8, gl_FragColor.a);

                    // --- Dynamic Glowing Highlights (Keep original feature) ---
                    vec3 cerebellumCenter = vec3(0.0, -0.4, -0.7);
                    vec3 stemCenter = vec3(0.0, -0.6, -0.1);
                    
                    float stemDist = distance(vCustomWorldPos, stemCenter);
                    float cerDist = distance(vCustomWorldPos, cerebellumCenter);
                    
                    float stemGlow = smoothstep(0.7, 0.0, stemDist); 
                    float cerGlow = smoothstep(0.6, 0.0, cerDist);
                    float topGlow = smoothstep(0.0, 1.5, vCustomWorldPos.y);
                    
                    float leftMask = step(vCustomWorldPos.x, 0.0);
                    float rightMask = step(0.0, vCustomWorldPos.x);

                    vec3 highlightColor = vec3(0.0);
                    float glowIntensity = 0.0;
                    float pulse = 1.0 + sin(uTime * 4.0) * 0.35; // Noticeable heartbeat flash

                    if (uFocusRegion == 1) { 
                        highlightColor = vec3(1.0, 1.0, 1.0); 
                        glowIntensity = stemGlow * pulse;
                    } else if (uFocusRegion == 2) { 
                        highlightColor = vec3(1.0, 1.0, 1.0); 
                        glowIntensity = cerGlow * pulse;
                    } else if (uFocusRegion == 3) {
                        highlightColor = vec3(0.0, 1.0, 1.0); // Cyan for Left
                        glowIntensity = topGlow * leftMask * pulse * 0.8;
                    } else if (uFocusRegion == 4) {
                        highlightColor = vec3(0.0, 1.0, 1.0); // Cyan for Right
                        glowIntensity = topGlow * rightMask * pulse * 0.8;
                    } else if (uFocusRegion == 5) {
                        highlightColor = vec3(0.0, 1.0, 1.0); // Cyan for Both
                        glowIntensity = topGlow * pulse * 0.8;
                    }

                    // Add intense white glow on top of the colored base when focused
                    gl_FragColor = vec4(mix(gl_FragColor.rgb, highlightColor, glowIntensity * 0.6), gl_FragColor.a);
                    `
                );
            };
        }

        // Apply shader to all meshes safely
        brainGroup.traverse((child) => {
            if (child.isMesh && child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach(m => applyGlowShader(m));
                } else {
                    applyGlowShader(child.material);
                }
            }
        });

        if (loaderEl) {
            setTimeout(() => loaderEl.style.opacity = '0', 400);
            setTimeout(() => loaderEl.style.pointerEvents = 'none', 1000);
        }
        console.log(`Loaded distinct 3D model for theme: ${themeName}`);
    });
}

function setTheme(themeName) {
    if (currentTheme === themeName) return;
    currentTheme = themeName;
    document.body.className = `theme-${themeName}`;
    
    document.querySelectorAll('.theme-btn').forEach(btn => {
        if (btn.getAttribute('data-theme') === themeName) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });

    if (renderer && scene) {
        if (themeName === 'friendly') {
            renderer.setClearColor(0xfdf8f5, 1);
            scene.fog = new THREE.FogExp2(0xfdf8f5, 0.04);
        } else if (themeName === 'medical') {
            renderer.setClearColor(0x0b0f19, 1);
            scene.fog = new THREE.FogExp2(0x0b0f19, 0.04);
        } else { 
            renderer.setClearColor(0x07070a, 0); 
            scene.fog = new THREE.FogExp2(0x07070a, 0.04);
        }
    }
}

function initThemeSelector() {
    document.querySelectorAll('.theme-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const theme = btn.getAttribute('data-theme');
            setTheme(theme);
            if (window.gameStats) window.gameStats.themeChanged = true;
            if (typeof addXP === 'function') addXP(10, 'Changed Visual Theme');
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
            h.el = document.getElementById(key === 'stem' ? 'hotspot-stem' : (key === 'cerebellum' ? 'hotspot-cer' : `hotspot-${key}`));
        }
        if (!h.el) continue;

        tempV.copy(h.pos);
        tempV.applyMatrix4(brainGroup.matrixWorld);
        tempV.project(camera);
        
        const x = (tempV.x * 0.5 + 0.5) * window.innerWidth;
        const y = (tempV.y * -0.5 + 0.5) * window.innerHeight;
        
        // Use transform for hardware-accelerated rendering (prevents severe layout thrashing)
        h.el.style.transform = `translate3d(calc(${x}px - 50%), calc(${y}px - 50%), 0)`;
        
        if (tempV.z > 1 || currentFocus !== null) {
            h.el.style.opacity = '0';
            h.el.style.pointerEvents = 'none';
        } else {
            h.el.style.opacity = '0.85';
            h.el.style.pointerEvents = 'auto';
        }
    }
}

// --- 4. ANIMATION LOOP ---
function animate() {
    requestAnimationFrame(animate);

    shaderUniforms.uTime.value = performance.now() * 0.001;

    // Animate electrical nerves outward
    if (nerveGroup && nerveGroup.visible) {
        nerveMaterials.forEach(mat => {
            mat.dashOffset -= 0.015; 
        });
    }

    if (controls) controls.update();

    updateHotspotsProjection();

    if (renderer && scene && camera) {
        renderer.render(scene, camera);
    }
}

// --- 5. CAMERA ENGINE (GSAP TRANSITIONS) ---
function hideAllPanels() {
    const panels = ['stem-panel', 'cer-panel', 'general-panel', 'frontal-panel', 'parietal-panel', 'occipital-panel', 'temporal-panel', 'left-panel', 'right-panel'];
    panels.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
}

function applyCameraAnimation() {
    if (camera && typeof gsap !== 'undefined') {
        if (controls) {
            controls.enabled = false;
            controls.autoRotate = (currentFocus === null);
        }

        gsap.to(camera.position, {
            x: targetCamPos.x,
            y: targetCamPos.y,
            z: targetCamPos.z,
            duration: 1.8,
            ease: "power4.inOut",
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

function focusTopView() {
    currentFocus = 'top';
    shaderUniforms.uFocusRegion.value = 5;
    targetCamPos = { x: 0.0, y: 4.5, z: -0.5 }; // Closer top down
    targetLookAt = { x: 0.0, y: 0.0, z: 0.0 };
    hideAllPanels();
    setTimeout(() => {
        const p = document.getElementById('general-panel');
        if (p) p.style.display = 'flex';
    }, 600);
    applyCameraAnimation();
}

function updateDualFocus() {
    if (leftCovered && rightCovered) {
        focusTopView();
        if (nerveGroup) nerveGroup.visible = true;
    } else if (leftCovered) {
        currentFocus = 'top-left';
        shaderUniforms.uFocusRegion.value = 3;
        targetCamPos = { x: -3.0, y: 3.5, z: -1.5 }; // Closer top left
        targetLookAt = { x: -0.5, y: 0.0, z: 0.0 };
        if (nerveGroup) nerveGroup.visible = true;
        hideAllPanels();
        setTimeout(() => {
            const p = document.getElementById('left-panel');
            if (p) p.style.display = 'flex';
        }, 600);
        applyCameraAnimation();
    } else if (rightCovered) {
        currentFocus = 'top-right';
        shaderUniforms.uFocusRegion.value = 4;
        targetCamPos = { x: 3.0, y: 3.5, z: -1.5 }; // Closer top right
        targetLookAt = { x: 0.5, y: 0.0, z: 0.0 };
        if (nerveGroup) nerveGroup.visible = true;
        hideAllPanels();
        setTimeout(() => {
            const p = document.getElementById('right-panel');
            if (p) p.style.display = 'flex';
        }, 600);
        applyCameraAnimation();
    } else {
        focusOnPart(null);
        if (nerveGroup) nerveGroup.visible = false;
    }
}

function focusOnPart(partName, force = false) {
    if (currentFocus === partName && !force) return;
    currentFocus = partName;
    
    if (partName && window.gameStats) {
        window.gameStats.regionsExplored.add(partName);
    }

    // Trigger volumetric shader uniform
    if (partName === 'stem') shaderUniforms.uFocusRegion.value = 1;
    else if (partName === 'cerebellum') shaderUniforms.uFocusRegion.value = 2;
    else shaderUniforms.uFocusRegion.value = 0;

    const stemPanel = document.getElementById('stem-panel');
    const cerPanel = document.getElementById('cer-panel');
    const generalPanel = document.getElementById('general-panel');
    const frontalPanel = document.getElementById('frontal-panel');
    const parietalPanel = document.getElementById('parietal-panel');
    const occipitalPanel = document.getElementById('occipital-panel');
    const temporalPanel = document.getElementById('temporal-panel');
    const factsSidebar = document.querySelector('.facts-sidebar');

    hideAllPanels();
    
    document.querySelectorAll('.hotspot-label').forEach(el => el.classList.remove('active'));

    if (partName === 'stem') {
        targetCamPos = { x: -3.0, y: -0.8, z: 0.0 };
        targetLookAt = { x: 0.0, y: -0.7, z: 0.0 };
        if (stemPanel) setTimeout(() => { stemPanel.style.display = 'flex'; }, 600);
    } 
    else if (partName === 'cerebellum') {
        targetCamPos = { x: -3.0, y: -0.5, z: 0.55 };
        targetLookAt = { x: 0.0, y: -0.5, z: 0.55 };
        if (cerPanel) setTimeout(() => { cerPanel.style.display = 'flex'; }, 600);
    } 
    else if (partName === 'frontal') {
        targetCamPos = { x: -3.0, y: 0.5, z: -0.6 };
        targetLookAt = { x: 0.0, y: 0.5, z: -0.6 };
        if (frontalPanel) setTimeout(() => { frontalPanel.style.display = 'flex'; }, 600);
    }
    else if (partName === 'parietal') {
        targetCamPos = { x: -3.0, y: 0.8, z: 0.3 };
        targetLookAt = { x: 0.0, y: 0.8, z: 0.3 };
        if (parietalPanel) setTimeout(() => { parietalPanel.style.display = 'flex'; }, 600);
    }
    else if (partName === 'occipital') {
        targetCamPos = { x: -3.0, y: 0.2, z: 0.8 };
        targetLookAt = { x: 0.0, y: 0.2, z: 0.8 };
        if (occipitalPanel) setTimeout(() => { occipitalPanel.style.display = 'flex'; }, 600);
    }
    else if (partName === 'temporal') {
        targetCamPos = { x: -3.0, y: -0.2, z: -0.1 };
        targetLookAt = { x: 0.0, y: -0.2, z: -0.1 };
        if (temporalPanel) setTimeout(() => { temporalPanel.style.display = 'flex'; }, 600);
    }
    else {
        targetCamPos = { ...defaultCamPos };
        targetLookAt = { ...defaultTarget };
        if (generalPanel) setTimeout(() => { generalPanel.style.display = 'flex'; }, 600);
    }
    
    // Always keep the sidebar container visible since it has the panels
    if (factsSidebar) {
        factsSidebar.classList.add('visible');
    }

    applyCameraAnimation();

    // Update UI active states
    document.querySelectorAll('.sim-btn').forEach(btn => btn.classList.remove('active'));
    if (partName) {
        const btn = document.querySelector(`.btn-${partName}`);
        if (btn) btn.classList.add('active');
    }
}

window.resetFullBrainView = function() {
    focusOnPart(null, true);
};

// --- 6. WEBSOCKET & SENSOR STREAM INTEGRATION ---
let socket;
let wsFirstPacket = true;
let lastWsStem = false;
let lastWsCer = false;

function initWebSocket() {
    const wsUri = window.location.host ? `ws://${window.location.host}` : 'ws://localhost:3000';
    socket = new WebSocket(wsUri);

    socket.onmessage = (event) => {
        const msg = event.data.trim();
    if (msg.includes("STATUS")) return;

    if (msg.startsWith("l:") || msg.startsWith("r:")) {
        const isLeft = msg.startsWith("l:");
        const isCovered = msg.includes("true");
        
        if (isLeft) {
            if (leftPending !== isCovered) {
                leftPending = isCovered;
                if (leftTimeout) clearTimeout(leftTimeout);
                leftTimeout = setTimeout(() => {
                    if (leftCovered !== isCovered) {
                        leftCovered = isCovered;
                        updateDualFocus();
                    }
                }, 300);
            }
        } else {
            if (rightPending !== isCovered) {
                rightPending = isCovered;
                if (rightTimeout) clearTimeout(rightTimeout);
                rightTimeout = setTimeout(() => {
                    if (rightCovered !== isCovered) {
                        rightCovered = isCovered;
                        updateDualFocus();
                    }
                }, 300);
            }
        }
        return;
    }

    try {
            const data = JSON.parse(msg);
            const stemVal = data.rawBrainStem !== undefined ? data.rawBrainStem : (data.brainStem ? 150 : 850);
            const cerVal = data.rawCerebellum !== undefined ? data.rawCerebellum : (data.cerebellum ? 150 : 850);
            
            updateSensorGauges(stemVal, cerVal);
            
            const currentStem = !!data.brainStem;
            const currentCer = !!data.cerebellum;
            
            if (wsFirstPacket) {
                lastWsStem = currentStem;
                lastWsCer = currentCer;
                wsFirstPacket = false;
            } else {
                if (currentStem !== lastWsStem || currentCer !== lastWsCer) {
                    if (currentStem) focusOnPart('stem');
                    else if (currentCer) focusOnPart('cerebellum');
                    else focusOnPart(null);
                    
                    lastWsStem = currentStem;
                    lastWsCer = currentCer;
                }
            }
        } catch (e) {}
    };
    
    socket.onclose = () => { setTimeout(initWebSocket, 3000); };
}

function updateSensorGauges(stemVal, cerVal) {
    const stemPct = Math.max(0, Math.min(100, ((1023 - stemVal) / 1023) * 100));
    const cerPct = Math.max(0, Math.min(100, ((1023 - cerVal) / 1023) * 100));

    const stemFill = document.getElementById('stem-fill');
    const cerFill = document.getElementById('cer-fill');
    if (stemFill) stemFill.style.width = `${stemPct}%`;
    if (cerFill) cerFill.style.width = `${cerPct}%`;

    const stemRawVal = document.getElementById('stem-raw-val');
    const cerRawVal = document.getElementById('cer-raw-val');
    if (stemRawVal) stemRawVal.innerText = stemVal;
    if (cerRawVal) cerRawVal.innerText = cerVal;
}

function triggerSimulation(type) {
    if (type === 'reset') {
        window.resetFullBrainView();
        if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ cerebellum: false, brainStem: false }));
        } else {
            updateSensorGauges(850, 850);
        }
        return;
    }

    if (['frontal', 'parietal', 'occipital', 'temporal'].includes(type)) {
        focusOnPart(type);
        return;
    }

    let payload = { cerebellum: false, brainStem: false };
    if (type === 'stem') payload.brainStem = true;
    else if (type === 'cer') payload.cerebellum = true;
    
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(payload));
    } else {
        const stemVal = payload.brainStem ? 150 : 850;
        const cerVal = payload.cerebellum ? 150 : 850;
        updateSensorGauges(stemVal, cerVal);
        focusOnPart(type);
    }
}

window.addEventListener('keydown', (e) => {
    if (e.key === 'c' || e.key === 'C') triggerSimulation('cer');
    else if (e.key === 's' || e.key === 'S') triggerSimulation('stem');
    else if (e.key === 'f' || e.key === 'F') triggerSimulation('frontal');
    else if (e.key === 'p' || e.key === 'P') triggerSimulation('parietal');
    else if (e.key === 'o' || e.key === 'O') triggerSimulation('occipital');
    else if (e.key === 't' || e.key === 'T') triggerSimulation('temporal');
    else if (e.key === 'r' || e.key === 'R') triggerSimulation('reset');
});

const btnStem = document.querySelector('.btn-stem');
const btnCer = document.querySelector('.btn-cer');
const btnFrontal = document.querySelector('.btn-frontal');
const btnParietal = document.querySelector('.btn-parietal');
const btnOccipital = document.querySelector('.btn-occipital');
const btnTemporal = document.querySelector('.btn-temporal');
const btnReset = document.querySelector('.btn-reset');

if (btnStem) btnStem.addEventListener('click', () => triggerSimulation('stem'));
if (btnCer) btnCer.addEventListener('click', () => triggerSimulation('cer'));
if (btnFrontal) btnFrontal.addEventListener('click', () => triggerSimulation('frontal'));
if (btnParietal) btnParietal.addEventListener('click', () => triggerSimulation('parietal'));
if (btnOccipital) btnOccipital.addEventListener('click', () => triggerSimulation('occipital'));
if (btnTemporal) btnTemporal.addEventListener('click', () => triggerSimulation('temporal'));
if (btnReset) btnReset.addEventListener('click', () => triggerSimulation('reset'));

const hotStem = document.getElementById('hotspot-stem');
const hotCer = document.getElementById('hotspot-cer');
const hotFrontal = document.getElementById('hotspot-frontal');
const hotParietal = document.getElementById('hotspot-parietal');
const hotOccipital = document.getElementById('hotspot-occipital');
const hotTemporal = document.getElementById('hotspot-temporal');

if (hotStem) hotStem.addEventListener('click', () => { triggerSimulation('stem'); if (typeof unlockBadge === 'function') unlockBadge('brain-explorer'); if (typeof addXP === 'function') addXP(20, 'Investigated Brain Stem'); });
if (hotCer) hotCer.addEventListener('click', () => { triggerSimulation('cer'); if (typeof unlockBadge === 'function') unlockBadge('brain-explorer'); if (typeof addXP === 'function') addXP(20, 'Investigated Cerebellum'); });
if (hotFrontal) hotFrontal.addEventListener('click', () => { triggerSimulation('frontal'); if (typeof unlockBadge === 'function') unlockBadge('brain-explorer'); if (typeof addXP === 'function') addXP(20, 'Investigated Frontal Lobe'); });
if (hotParietal) hotParietal.addEventListener('click', () => { triggerSimulation('parietal'); if (typeof unlockBadge === 'function') unlockBadge('brain-explorer'); if (typeof addXP === 'function') addXP(20, 'Investigated Parietal Lobe'); });
if (hotOccipital) hotOccipital.addEventListener('click', () => { triggerSimulation('occipital'); if (typeof unlockBadge === 'function') unlockBadge('brain-explorer'); if (typeof addXP === 'function') addXP(20, 'Investigated Occipital Lobe'); });
if (hotTemporal) hotTemporal.addEventListener('click', () => { triggerSimulation('temporal'); if (typeof unlockBadge === 'function') unlockBadge('brain-explorer'); if (typeof addXP === 'function') addXP(20, 'Investigated Temporal Lobe'); });

function startApp() {
    init3D();
    initWebSocket();
    initThemeSelector();
}

if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', startApp);
} else {
    startApp();
}

// --- 6. DYNAMIC BADGE SYSTEM ---
window.gameStats = {
    totalQuizzesTaken: 0,
    perfectQuizzes: 0,
    hardQuizzesTaken: 0,
    modulesCompleted: 0,
    regionsExplored: new Set(),
    themeChanged: false,
    settingsSaved: false,
    profileUploaded: false,
    achievementsViewed: false
};

const badgesData = [
    { id: 'first-login', title: 'Welcome', icon: '👋', color: 'linear-gradient(135deg, #e0f2fe, #bae6fd)', isUnlocked: false, lockedDesc: 'Log into your account.', unlockedDesc: 'Started your neuro journey!', check: () => window.isLoggedIn },
    { id: 'first-xp', title: 'First Steps', icon: '🌱', color: 'linear-gradient(135deg, #dcfce7, #86efac)', isUnlocked: false, lockedDesc: 'Earn your first XP.', unlockedDesc: 'Earned your first XP point!', check: () => currentXP > 0 },
    { id: 'level-2', title: 'Level 2', icon: '📈', color: 'linear-gradient(135deg, #fef3c7, #fde047)', isUnlocked: false, lockedDesc: 'Reach Level 2.', unlockedDesc: 'Reached Level 2!', check: () => currentLevel >= 2 },
    { id: 'brain-explorer', title: 'Explorer', icon: '🧠', color: 'linear-gradient(135deg, #f3e8ff, #d8b4fe)', isUnlocked: false, lockedDesc: 'Click on a brain region.', unlockedDesc: 'Interacted with the 3D map.', check: () => window.gameStats.regionsExplored.size > 0 },
    { id: 'theme-changer', title: 'Designer', icon: '🎨', color: 'linear-gradient(135deg, #fee2e2, #fca5a5)', isUnlocked: false, lockedDesc: 'Change the visual theme.', unlockedDesc: 'Customized your UI.', check: () => window.gameStats.themeChanged },
    { id: 'settings-saved', title: 'Configurator', icon: '⚙️', color: 'linear-gradient(135deg, #e0e7ff, #a5b4fc)', isUnlocked: false, lockedDesc: 'Save your settings.', unlockedDesc: 'Updated account settings.', check: () => window.gameStats.settingsSaved },
    { id: 'profile-pic', title: 'Photogenic', icon: '📸', color: 'linear-gradient(135deg, #ffedd5, #fdba74)', isUnlocked: false, lockedDesc: 'Upload a profile picture.', unlockedDesc: 'Added a custom avatar.', check: () => window.gameStats.profileUploaded },
    { id: 'quiz-taker', title: 'Student', icon: '📝', color: 'linear-gradient(135deg, #ccfbf1, #5eead4)', isUnlocked: false, lockedDesc: 'Complete one quiz.', unlockedDesc: 'Finished your first quiz.', check: () => window.gameStats.totalQuizzesTaken >= 1 },
    { id: 'first-module', title: 'Scholar', icon: '📚', color: 'linear-gradient(135deg, #fae8ff, #d946ef)', isUnlocked: false, lockedDesc: 'Complete a learning module.', unlockedDesc: 'Finished a module.', check: () => window.gameStats.modulesCompleted > 0 },
    { id: 'achievements-viewer', title: 'Goal Setter', icon: '🏆', color: 'linear-gradient(135deg, #fce7f3, #f472b6)', isUnlocked: false, lockedDesc: 'View the Achievements tab.', unlockedDesc: 'Checked your progress.', check: () => window.gameStats.achievementsViewed },
    { id: 'level-3', title: 'Level 3', icon: '🔥', color: 'linear-gradient(135deg, #fef3c7, #fde047)', isUnlocked: false, lockedDesc: 'Reach Level 3.', unlockedDesc: 'Reached Level 3!', check: () => currentLevel >= 3 },
    { id: 'xp-500', title: '500 XP', icon: '💯', color: 'linear-gradient(135deg, #dcfce7, #86efac)', isUnlocked: false, lockedDesc: 'Earn 500 XP.', unlockedDesc: 'Amassed 500 XP.', check: () => currentXP >= 500 },
    { id: 'perfect-quiz', title: 'Perfect Score', icon: '⭐', color: 'linear-gradient(135deg, #fef08a, #eab308)', isUnlocked: false, lockedDesc: 'Score 100% on a quiz.', unlockedDesc: 'Aced a quiz!', check: () => window.gameStats.perfectQuizzes >= 1 },
    { id: 'quiz-3', title: 'Test Taker', icon: '🎓', color: 'linear-gradient(135deg, #e0f2fe, #7dd3fc)', isUnlocked: false, lockedDesc: 'Take 3 quizzes.', unlockedDesc: 'Completed 3 quizzes.', check: () => window.gameStats.totalQuizzesTaken >= 3 },
    { id: 'explorer-frontal', title: 'Frontal Master', icon: '🎯', color: 'linear-gradient(135deg, #fee2e2, #fca5a5)', isUnlocked: false, lockedDesc: 'Explore the Frontal Lobe.', unlockedDesc: 'Discovered the Frontal Lobe.', check: () => window.gameStats.regionsExplored.has('frontal') },
    { id: 'explorer-parietal', title: 'Parietal Master', icon: '🤚', color: 'linear-gradient(135deg, #dcfce7, #86efac)', isUnlocked: false, lockedDesc: 'Explore the Parietal Lobe.', unlockedDesc: 'Discovered the Parietal Lobe.', check: () => window.gameStats.regionsExplored.has('parietal') },
    { id: 'explorer-occipital', title: 'Occipital Master', icon: '👁️', color: 'linear-gradient(135deg, #ffedd5, #fdba74)', isUnlocked: false, lockedDesc: 'Explore the Occipital Lobe.', unlockedDesc: 'Discovered the Occipital Lobe.', check: () => window.gameStats.regionsExplored.has('occipital') },
    { id: 'explorer-temporal', title: 'Temporal Master', icon: '👂', color: 'linear-gradient(135deg, #e0e7ff, #a5b4fc)', isUnlocked: false, lockedDesc: 'Explore the Temporal Lobe.', unlockedDesc: 'Discovered the Temporal Lobe.', check: () => window.gameStats.regionsExplored.has('temporal') },
    { id: 'explorer-stem', title: 'Stem Master', icon: '⚡', color: 'linear-gradient(135deg, #fae8ff, #d946ef)', isUnlocked: false, lockedDesc: 'Explore the Brain Stem.', unlockedDesc: 'Discovered the Brain Stem.', check: () => window.gameStats.regionsExplored.has('stem') },
    { id: 'explorer-cer', title: 'Cerebellum Master', icon: '⚖️', color: 'linear-gradient(135deg, #ccfbf1, #5eead4)', isUnlocked: false, lockedDesc: 'Explore the Cerebellum.', unlockedDesc: 'Discovered the Cerebellum.', check: () => window.gameStats.regionsExplored.has('cer') },
    { id: 'level-4', title: 'Level 4', icon: '🚀', color: 'linear-gradient(135deg, #fef3c7, #f59e0b)', isUnlocked: false, lockedDesc: 'Reach Level 4.', unlockedDesc: 'Reached Level 4!', check: () => currentLevel >= 4 },
    { id: 'xp-1000', title: '1K Club', icon: '💎', color: 'linear-gradient(135deg, #dcfce7, #22c55e)', isUnlocked: false, lockedDesc: 'Earn 1000 XP.', unlockedDesc: 'Amassed 1000 XP.', check: () => currentXP >= 1000 },
    { id: 'all-regions', title: 'Cartographer', icon: '🗺️', color: 'linear-gradient(135deg, #e0f2fe, #0ea5e9)', isUnlocked: false, lockedDesc: 'Explore all 6 brain regions.', unlockedDesc: 'Mapped the whole brain!', check: () => window.gameStats.regionsExplored.size >= 6 },
    { id: 'quiz-10', title: 'Quiz Master', icon: '🧠', color: 'linear-gradient(135deg, #f3e8ff, #a855f7)', isUnlocked: false, lockedDesc: 'Take 10 quizzes.', unlockedDesc: 'Completed 10 quizzes.', check: () => window.gameStats.totalQuizzesTaken >= 10 },
    { id: 'perfect-3', title: 'Flawless', icon: '✨', color: 'linear-gradient(135deg, #fef08a, #eab308)', isUnlocked: false, lockedDesc: 'Get 3 perfect quiz scores.', unlockedDesc: 'Aced 3 quizzes!', check: () => window.gameStats.perfectQuizzes >= 3 },
    { id: 'hard-quiz', title: 'Expert Mode', icon: '⚔️', color: 'linear-gradient(135deg, #fee2e2, #ef4444)', isUnlocked: false, lockedDesc: 'Complete a Hard quiz.', unlockedDesc: 'Passed a Hard difficulty quiz.', check: () => window.gameStats.hardQuizzesTaken >= 1 },
    { id: 'level-5', title: 'Level 5', icon: '👑', color: 'linear-gradient(135deg, #fef3c7, #f59e0b)', isUnlocked: false, lockedDesc: 'Reach Level 5.', unlockedDesc: 'Reached Level 5!', check: () => currentLevel >= 5 },
    { id: 'xp-2000', title: 'Neuro-Pioneer', icon: '🌌', color: 'linear-gradient(135deg, #f3e8ff, #d8b4fe)', isUnlocked: false, lockedDesc: 'Earn 2000 XP.', unlockedDesc: 'Amassed 2000 XP.', check: () => currentXP >= 2000 },
    { id: 'perfect-10', title: 'Savant', icon: '🔮', color: 'linear-gradient(135deg, #fae8ff, #d946ef)', isUnlocked: false, lockedDesc: 'Get 10 perfect quiz scores.', unlockedDesc: 'Aced 10 quizzes!', check: () => window.gameStats.perfectQuizzes >= 10 },
    { id: 'grandmaster', title: 'Grandmaster', icon: '🏆', color: 'linear-gradient(135deg, #fef08a, #ca8a04)', isUnlocked: false, lockedDesc: 'Unlock all other 29 badges.', unlockedDesc: '100% Completion!', check: () => window.badgesData && window.badgesData.filter(b => b.id !== 'grandmaster' && b.isUnlocked).length === 29 }
];

window.badgesData = badgesData;

window.checkBadgeUnlocks = function() {
    if (!window.badgesData) return;
    let newlyUnlocked = false;
    window.badgesData.forEach(badge => {
        if (!badge.isUnlocked && badge.check && badge.check()) {
            badge.isUnlocked = true;
            newlyUnlocked = true;
            
            // Animation
            setTimeout(() => {
                const el = document.getElementById(`badge-ui-${badge.id}`);
                if (el) { el.style.transform = 'scale(1.1)'; setTimeout(() => el.style.transform = 'scale(1)', 300); }
            }, 100);
        }
    });
    if (newlyUnlocked) renderBadges();
};

function renderBadges() {
    const container = document.getElementById('badge-container');
    if (!container) return;
    
    container.innerHTML = '';
    
    badgesData.forEach(badge => {
        const stateClass = badge.isUnlocked ? 'unlocked' : 'badge-locked';
        const titleSuffix = badge.isUnlocked ? '' : ' (Locked)';
        const desc = badge.isUnlocked ? badge.unlockedDesc : badge.lockedDesc;
        const overlay = badge.isUnlocked ? '' : '<div class="locked-overlay">🔒</div>';
        
        const html = `
            <div class="badge-circle ${stateClass}" id="badge-ui-${badge.id}" style="background: ${badge.color};">
                <div class="badge-icon">${badge.icon}</div>
                ${overlay}
                <div class="badge-tooltip">
                    <strong>${badge.title}${titleSuffix}</strong>
                    ${desc}
                </div>
            </div>
        `;
        container.insertAdjacentHTML('beforeend', html);
    });
}

window.unlockBadge = function(id) {
    const badge = badgesData.find(b => b.id === id);
    if (badge && !badge.isUnlocked) {
        badge.isUnlocked = true;
        renderBadges();
        
        // Add a nice subtle pop animation to the newly unlocked badge
        setTimeout(() => {
            const el = document.getElementById(`badge-ui-${id}`);
            if (el) {
                el.style.transform = 'scale(1.1)';
                setTimeout(() => { el.style.transform = 'scale(1)'; }, 300);
            }
        }, 50);
    }
};

// Initialize badges on load
document.addEventListener('DOMContentLoaded', () => {
    renderBadges();
    
    // Attach trigger to Learner Progress modules for Synapse Scholar
    document.querySelectorAll('.dash-module-row').forEach(row => {
        row.addEventListener('click', () => {
            if (window.gameStats) window.gameStats.modulesCompleted++;
            addXP(50, 'Completed a Module');
        });
    });
});

// --- 7. DYNAMIC LEVELING & PROGRESS SYSTEM ---
let currentXP = 0;
let currentLevel = 1;
let userStreak = 0;
let userUnitProgress = {};
let guestUnitProgress = {};

window.getUserUnitProgress = function(unitKey) {
    if (isLoggedIn) {
        return userUnitProgress[unitKey] || 0;
    } else {
        return guestUnitProgress[unitKey] || 0;
    }
};

window.setUserUnitProgress = function(unitKey, progress) {
    if (isLoggedIn) {
        userUnitProgress[unitKey] = Math.max(userUnitProgress[unitKey] || 0, progress);
        try {
            localStorage.setItem(`unitProgress_${registeredFirstName}`, JSON.stringify(userUnitProgress));
        } catch (e) {
            console.warn(e);
        }
    } else {
        guestUnitProgress[unitKey] = Math.max(guestUnitProgress[unitKey] || 0, progress);
    }
};

window.saveUserStreak = function() {
    if (isLoggedIn) {
        try {
            localStorage.setItem(`userStreak_${registeredFirstName}`, userStreak);
        } catch (e) {
            console.warn(e);
        }
    }
};

window.updatePathHeaderStats = function() {
    const streakEl = document.getElementById('path-streak-text');
    const xpEl = document.getElementById('path-xp-text');
    const levelEl = document.getElementById('path-level-badge');

    if (streakEl) streakEl.innerText = `${userStreak} Days`;
    if (xpEl) xpEl.innerText = `${currentXP} XP`;
    if (levelEl) levelEl.innerText = `Lvl ${currentLevel}`;
};

// Progressive XP thresholds: Level 1 needs 100 XP total, Level 2 needs 300 XP total, Level 3 needs 500 XP total, etc.
window.getTotalXPRequiredForLevel = function(level) {
    if (level <= 1) return 0;
    return 100 + (level - 2) * 200;
};

window.getLevelFromXP = function(xp) {
    if (xp < 100) return 1;
    if (xp < 300) return 2;
    if (xp < 500) return 3;
    if (xp < 700) return 4;
    return 5; // maxLevel
};

const maxLevel = 5;

const levelTitles = [
    "NOVICE",
    "APPRENTICE",
    "SCHOLAR",
    "SPECIALIST",
    "MASTER"
];

function logActivity(message) {
    const feed = document.getElementById('ui-activity-feed');
    if (!feed) return;
    
    const html = `
        <li>
            <div class="activity-dot"></div>
            <div>
                <strong>${message}</strong>
                <p>Just now</p>
            </div>
        </li>
    `;
    
    feed.insertAdjacentHTML('afterbegin', html);
    
    // Keep only last 4 items
    if (feed.children.length > 4) {
        feed.removeChild(feed.lastElementChild);
    }
}

window.addXP = function(amount, activityName) {
    if (currentLevel >= maxLevel) return; // Max level reached
    
    currentXP += amount;
    logActivity(`${activityName} (+${amount} XP)`);
    
    const newLevel = getLevelFromXP(currentXP);
    
    if (newLevel > currentLevel && newLevel <= maxLevel) {
        currentLevel = newLevel;
        logActivity(`🎉 LEVELED UP to Level ${currentLevel}!`);
        
        const title = document.getElementById('ui-level-title');
        if (title) {
            title.innerText = `You reached Level ${currentLevel}!`;
            title.style.color = '#10b981';
            setTimeout(() => { title.style.color = '#1e1b4b'; title.innerText = 'Keep it up!'; }, 3000);
        }
        
        // Check Neuro Pioneer Badge
        if (currentLevel === maxLevel) {
            if (typeof unlockBadge === 'function') unlockBadge('neuro-pioneer');
        }
    }
    
    if (isLoggedIn) {
        localStorage.setItem(`userXP_${registeredFirstName}`, currentXP);
        localStorage.setItem(`userLevel_${registeredFirstName}`, currentLevel);
    }
    
    if (typeof updateLearnerHomeUI === 'function') updateLearnerHomeUI();
    if (typeof checkBadgeUnlocks === 'function') checkBadgeUnlocks();
};

window.updateLearnerHomeUI = function() {
    const xpText = document.getElementById('ui-xp-text');
    const xpBar = document.getElementById('ui-xp-bar');
    const levelBadge = document.getElementById('ui-level-badge');
    const levelTitle = document.getElementById('ui-level-title');
    
    // Pie chart elements
    const pieChart = document.getElementById('ui-pie-chart');
    const pieValue = document.getElementById('ui-pie-value');
    const pieText = document.getElementById('ui-pie-text');
    
    if (currentLevel >= maxLevel) {
        if (xpText) xpText.innerText = `MAX XP`;
        if (xpBar) xpBar.style.width = `100%`;
        if (levelBadge) levelBadge.innerText = `LEVEL ${maxLevel}: ${levelTitles[maxLevel - 1]}`;
        
        if (pieChart) pieChart.style.background = `conic-gradient(#10b981 100%, #f1f5f9 100%)`;
        if (pieValue) pieValue.innerText = `100%`;
        if (pieText) pieText.innerText = `Max level reached!`;
    } else {
        const xpForCurrentLevel = getTotalXPRequiredForLevel(currentLevel);
        const xpForNextLevel = getTotalXPRequiredForLevel(currentLevel + 1);
        const xpSpan = xpForNextLevel - xpForCurrentLevel;
        const xpGainedInLevel = currentXP - xpForCurrentLevel;
        const percentage = Math.min(100, (xpGainedInLevel / xpSpan) * 100);
        
        if (xpText) xpText.innerText = `${xpGainedInLevel} / ${xpSpan} XP`;
        if (xpBar) xpBar.style.width = `${percentage}%`;
        if (levelBadge) levelBadge.innerText = `LEVEL ${currentLevel}: ${levelTitles[currentLevel - 1]}`;
        if (levelTitle) levelTitle.innerText = `Keep it up, ${registeredFirstName}!`;
        
        // Update Pie Chart
        if (pieChart) {
            pieChart.style.background = `conic-gradient(#6366f1 ${percentage}%, #f1f5f9 ${percentage}%)`;
        }
        if (pieValue) {
            pieValue.innerText = `${Math.floor(percentage)}%`;
        }
        if (pieText) {
            pieText.innerText = `Earn ${xpSpan - xpGainedInLevel} more XP to hit Level ${currentLevel + 1}!`;
        }
    }
    
    // Update Timeline dots
    for (let i = 1; i <= maxLevel; i++) {
        const dot = document.getElementById(`dot-lvl${i}`);
        if (dot) {
            if (i < currentLevel) dot.className = 'timeline-dot completed';
            else if (i === currentLevel) dot.className = 'timeline-dot active';
            else dot.className = 'timeline-dot';
        }
    }
};

window.loadUserProgress = function() {
    const savedXP = localStorage.getItem(`userXP_${registeredFirstName}`);
    const savedLevel = localStorage.getItem(`userLevel_${registeredFirstName}`);
    const savedStreak = localStorage.getItem(`userStreak_${registeredFirstName}`);
    const savedKeys = localStorage.getItem(`userKeys_${registeredFirstName}`);
    const savedHearts = localStorage.getItem(`userHearts_${registeredFirstName}`);
    const savedProgress = localStorage.getItem(`unitProgress_${registeredFirstName}`);
    
    if (savedXP !== null) currentXP = parseInt(savedXP, 10);
    else currentXP = 0;
    
    if (savedLevel !== null) currentLevel = parseInt(savedLevel, 10);
    else currentLevel = 1;

    if (savedStreak !== null) userStreak = parseInt(savedStreak, 10);
    else userStreak = 0;

    if (savedKeys !== null) userKeys = parseInt(savedKeys, 10);
    else userKeys = 13;

    if (savedHearts !== null) userHearts = parseInt(savedHearts, 10);
    else userHearts = 10;

    if (savedProgress) {
        try {
            userUnitProgress = JSON.parse(savedProgress) || {};
        } catch (e) {
            userUnitProgress = {};
        }
    } else {
        userUnitProgress = {};
    }
    
    updateLearnerHomeUI();
    updatePathHeaderStats();
};

// --- 8. ADAPTIVE QUIZ SYSTEM (13 MIDDLE SCHOOL UNITS - 4 CLEAN PILL CHOICES) ---
const quizBank = {
    frontal_lobe: {
        questions: [
            {
                q: "Which lobe is known as 'The Boss' because it helps you make decisions and set goals?",
                options: ["Frontal Lobe", "Occipital Lobe", "Parietal Lobe", "Temporal Lobe"],
                answer: 0,
                explanation: "The Frontal Lobe sits right behind your forehead and acts as the CEO of your brain, managing planning, choices, and reasoning!"
            },
            {
                q: "When you feel like blurting out an answer in class but hold back and raise your hand, which superpower are you using?",
                options: ["Impulse Control (Self-Control)", "Night Vision", "Autonomic Breathing", "Echo Location"],
                answer: 0,
                explanation: "Impulse control is managed by your prefrontal cortex in the frontal lobe, helping you pause and think before you act!"
            },
            {
                q: "Until about what age does the human Frontal Lobe keep remodeling and growing connections?",
                options: ["Until about 25 years old", "It stops growing at age 5", "It stops growing at age 10", "It stops growing at age 14"],
                answer: 0,
                explanation: "The Frontal Lobe is the last part of your brain to mature, continuing to remodel and sharpen until you are about 25!"
            }
        ]
    },
    parietal_lobe: {
        questions: [
            {
                q: "What is the primary superpower of the Parietal Lobe located near the top of your head?",
                options: ["Processing touch, temperature, and body GPS", "Hearing music and understanding vocabulary", "Pumping blood and breathing", "Storing visual colors"],
                answer: 0,
                explanation: "The Parietal Lobe is your brain's touch and spatial headquarters. It feels softness, sharpness, temperature, and tracks your limbs!"
            },
            {
                q: "What is 'proprioception' (your body's built-in 3D GPS)?",
                options: ["Knowing where your arms and legs are located even with eyes closed", "The ability to smell food from another room", "The power to remember people's names", "The reflex to blink in bright sun"],
                answer: 0,
                explanation: "Proprioception is your body's 6th sense! Tiny sensors in your muscles tell your parietal lobe your body's exact pose even in darkness."
            },
            {
                q: "Why do your fingertips and lips get huge VIP real estate on the sensory homunculus touch map?",
                options: ["They have thousands of sensitive touch sensors squeezed together", "They are physically the heaviest body parts", "They contain tiny bones", "They produce the most heat"],
                answer: 0,
                explanation: "Your hands, fingers, and lips are packed with touch sensors for exploring the world, so your brain gives them giant space on its touch map!"
            }
        ]
    },
    occipital_lobe: {
        questions: [
            {
                q: "Even though your eyes are on the front of your face, where is the vision center of your brain located?",
                options: ["At the very back of your head (Occipital Lobe)", "Underneath your chin", "Inside your nose", "Behind your ears"],
                answer: 0,
                explanation: "The Occipital Lobe sits at the very back of your skull and processes all the raw light captured by your eyes!"
            },
            {
                q: "Which nerve acts like a high-speed fiber-optic HDMI cable carrying video from your retina to your brain?",
                options: ["Optic Nerve", "Sciatic Nerve", "Auditory Nerve", "Vagus Nerve"],
                answer: 0,
                explanation: "The optic nerve bundles over 1 million nerve fibers, streaming high-definition visual signals from your retina straight to the occipital lobe!"
            },
            {
                q: "Why do people sometimes 'see stars' when they accidentally bump the back of their skull?",
                options: ["The physical bump mechanically jostles visual neurons into flashing phantom lights", "The skull catches on fire", "The eyes disconnect from the brain", "Outside starlight enters the skull"],
                answer: 0,
                explanation: "A bump to the back of the skull mechanically stimulates visual neurons in the occipital lobe, causing the brain to perceive brief flashes of light!"
            }
        ]
    },
    temporal_lobe: {
        questions: [
            {
                q: "Where are the Temporal Lobes located, and what is one of their main jobs?",
                options: ["Behind your ears; processing hearing, speech, and memories", "Inside your teeth; tasting sugar", "Above your eyebrows; blinking", "At your collarbone; breathing"],
                answer: 0,
                explanation: "Your temporal lobes sit behind your temples and ears, housing the auditory cortex that decodes music, voices, and spoken words!"
            },
            {
                q: "Which seahorse-shaped structure inside the temporal lobe turns daily experiences into lasting memories?",
                options: ["The Hippocampus", "The Retina", "The Medulla", "The Spinal Cord"],
                answer: 0,
                explanation: "The Hippocampus (Greek for 'seahorse') acts like your brain's save button, converting short-term events into permanent memories!"
            },
            {
                q: "Which area in the temporal lobe is responsible for understanding and making sense of spoken words?",
                options: ["Wernicke's Area", "Corpus Callosum", "Motor Strip", "Optic Chiasm"],
                answer: 0,
                explanation: "Wernicke's area helps you comprehend sentences, lyrics, and conversation so you understand what people are saying to you!"
            }
        ]
    },
    cer_balance: {
        questions: [
            {
                q: "What does the Latin word 'Cerebellum' literally mean?",
                options: ["Little Brain", "Big Boss", "Lightning Bolt", "Life Bridge"],
                answer: 0,
                explanation: "'Cerebellum' is Latin for 'Little Brain'—even though it's compact, it holds more than 50% of all neurons in your entire brain!"
            },
            {
                q: "When you stand on one foot or skateboard on a ramp without falling, which brain part keeps you balanced?",
                options: ["Cerebellum", "Occipital Lobe", "Corpus Callosum", "Broca's Area"],
                answer: 0,
                explanation: "The cerebellum constantly receives balance signals from fluid in your inner ear and keeps your core muscles upright!"
            },
            {
                q: "What special fan-shaped brain cells inside the cerebellum make hundreds of thousands of connections for balance?",
                options: ["Purkinje Cells", "Red Blood Cells", "Skin Cells", "Optic Cones"],
                answer: 0,
                explanation: "Purkinje cells have gorgeous tree-like branches that receive up to 200,000 signals at once to calculate balance in real time!"
            }
        ]
    },
    cer_muscle_memory: {
        questions: [
            {
                q: "What is 'muscle memory'?",
                options: ["Physical skills stored as automatic habits through practice", "Muscles that can remember phone numbers", "A muscle that grows larger during sleep", "The ability to lift heavy weights once"],
                answer: 0,
                explanation: "Muscle memory is procedural memory stored in the cerebellum, allowing you to ride a bike or type on a keyboard without thinking about each finger movement!"
            },
            {
                q: "Why do you never forget how to ride a bicycle even after years of not riding one?",
                options: ["The cerebellum locked the balance and pedaling program into automatic procedural memory", "The tires remember your weight", "Your bones store the steering angle", "Your eyes memorize the road"],
                answer: 0,
                explanation: "Once the cerebellum wires a physical skill through repetition, it stays locked in your procedural vault for decades!"
            },
            {
                q: "When an athlete practices free throws or a musician practices chords repeatedly, what are they training?",
                options: ["Cerebellar neural circuits for automatic precision", "Only their arm bone thickness", "Their occipital pupil size", "Their temporal eardrums"],
                answer: 0,
                explanation: "Repetition creates myelinated neural pathways in the cerebellum that make physical movements lightning-fast and effortless!"
            }
        ]
    },
    cer_coordination: {
        questions: [
            {
                q: "How does the Cerebellum act like 'auto-correct' for your body's movements?",
                options: ["It compares intended motion with actual motion and instantly corrects errors", "It automatically spells words for you", "It makes your limbs move randomly", "It replaces your muscles with robotic servos"],
                answer: 0,
                explanation: "The cerebellum constantly checks what your frontal lobe wanted to do versus where your hand actually is, making micro-adjustments so your movements are smooth!"
            },
            {
                q: "What happens to a person's movements if their cerebellum is temporarily impaired?",
                options: ["Movements become jerky, clumsy, and difficult to coordinate", "They can hear dog whistles", "Their vision becomes 4K resolution", "Their heartbeat doubles permanently"],
                answer: 0,
                explanation: "Without cerebellar coordination (ataxia), simple tasks like touching your finger to your nose become shaky and imprecise."
            },
            {
                q: "When you reach out to grab a glass of water without knocking it over, what calculates the exact deceleration?",
                options: ["Cerebellum", "Retina", "Spinal reflex arc", "Vagus nerve"],
                answer: 0,
                explanation: "Your cerebellum times the exact microsecond your arm needs to slow down so your fingers clasp the cup gently instead of smacking it!"
            }
        ]
    },
    stem_medulla: {
        questions: [
            {
                q: "Which part of the brain stem is your body's 24/7 life-support autopilot for heartbeat and breathing?",
                options: ["Medulla Oblongata", "Occipital Lobe", "Hippocampus", "Corpus Callosum"],
                answer: 0,
                explanation: "The Medulla Oblongata is the lowest part of your brain stem, controlling vital autonomic functions like your pulse and lung breathing day and night!"
            },
            {
                q: "Why don't you have to remember to breathe while you are asleep?",
                options: ["The medulla's respiratory center automatically triggers breathing cycles", "Your pillows breathe for you", "The frontal lobe stays awake all night", "Lungs have their own thinking brains"],
                answer: 0,
                explanation: "The medulla monitors carbon dioxide levels in your blood and automatically commands your diaphragm to breathe without conscious thought!"
            },
            {
                q: "Which protective reflex is controlled directly by the Medulla to clear your airways?",
                options: ["Coughing and Sneezing", "Dancing", "Solving math problems", "Recognizing faces"],
                answer: 0,
                explanation: "The medulla triggers rapid protective reflexes like coughing, sneezing, vomiting, and swallowing to keep harmful substances out of your lungs!"
            }
        ]
    },
    stem_pons_midbrain: {
        questions: [
            {
                q: "What does the Latin word 'Pons' mean, and what is its main structure in the brain stem?",
                options: ["'Bridge'; connecting the cerebrum, cerebellum, and spinal cord", "'Shield'; protecting the forehead", "'Anchor'; holding the eyes in place", "'Battery'; generating electric sparks"],
                answer: 0,
                explanation: "Pons means 'Bridge' in Latin. It acts as the major communications highway bridging messages between the brain and spinal cord!"
            },
            {
                q: "How does the Midbrain help protect you when someone throws a ball at your face?",
                options: ["It triggers rapid unconscious visual reflexes like ducking and blinking", "It plans your response for next week", "It sends an email alert", "It shuts off all sensory hearing"],
                answer: 0,
                explanation: "The midbrain's superior colliculi control lightning-fast orienting reflexes, making your head duck and eyes blink in under 50 milliseconds!"
            },
            {
                q: "What prevents you from physically acting out your wildest dreams while sleeping during REM sleep?",
                options: ["The Pons sends signals that temporarily relax and paralyze your large voluntary muscles", "Your blanket holds you down", "Your ears turn off all sounds", "Your eyes close tight"],
                answer: 0,
                explanation: "The Pons produces REM atonia—a safe, temporary motor paralysis that keeps you still so you don't run or jump out of bed while dreaming!"
            }
        ]
    },
    stem_ras: {
        questions: [
            {
                q: "What does the Reticular Activating System (RAS) act like inside your brain?",
                options: ["The brain's master dimmer switch and filter", "A loud megaphone", "A musical instrument", "A camera flash"],
                answer: 0,
                explanation: "The RAS works like a dimmer switch for consciousness, dialing up alertness when you wake up and dialing it down when it's time to sleep!"
            },
            {
                q: "Why don't you constantly feel your socks or clothes touching your skin right now?",
                options: ["The RAS filters out 99% of predictable background sensory noise", "Your skin is completely numb", "Clothes do not produce friction", "The sensory nerves turn off entirely"],
                answer: 0,
                explanation: "The RAS filters out repetitive, non-dangerous signals so your conscious brain isn't overwhelmed by trivial sensory clutter!"
            },
            {
                q: "Why does hearing your own name called in a crowded, noisy cafeteria instantly grab your attention?",
                options: ["The RAS recognizes your name as a high-priority alert and wakes up your conscious cortex", "Sound waves bend around other people", "Only your name travels at the speed of sound", "Your ears grow larger"],
                answer: 0,
                explanation: "Known as the 'Cocktail Party Effect', your RAS acts as a smart bouncer, letting crucial personal information slice through loud background chatter!"
            }
        ]
    },
    hemi_crossing: {
        questions: [
            {
                q: "What does 'contralateral wiring' mean in the human nervous system?",
                options: ["The left hemisphere controls the right side of the body, and vice versa", "Both hemispheres only control the left side", "Nerves never cross in the body", "The brain only controls the head"],
                answer: 0,
                explanation: "Contralateral means 'opposite side'. Nerves cross over in the brain stem (decussation), so your left brain controls your right hand and leg!"
            },
            {
                q: "If you move your right index finger to click a computer mouse, which side of your brain sent the movement command?",
                options: ["Left Motor Strip (Frontal Lobe)", "Right Occipital Lobe", "Right Cerebellum only", "Spinal cord bone"],
                answer: 0,
                explanation: "The motor command originates in the primary motor strip of your LEFT frontal lobe and crosses over in the medulla to move your right hand!"
            },
            {
                q: "Where does the major crossing of motor nerve fibers happen as they travel down from the brain?",
                options: ["At the base of the Brain Stem (Pyramidal Decussation)", "Inside the cornea of the eye", "In your knee joint", "Inside the skull forehead"],
                answer: 0,
                explanation: "Over 85% of motor fibers cross over at the pyramidal decussation in the lower brain stem, forming the contralateral wiring!"
            }
        ]
    },
    hemi_specialization: {
        questions: [
            {
                q: "Which hemisphere typically specializes in language, grammar, reading, and step-by-step logic?",
                options: ["Left Hemisphere", "Right Hemisphere", "Cerebellum", "Spinal Cord"],
                answer: 0,
                explanation: "In about 95% of right-handed people, the Left Hemisphere houses language centers (Broca's and Wernicke's areas) and handles analytical reasoning!"
            },
            {
                q: "Which hemisphere typically excels at recognizing faces, spatial 3D shapes, and musical melodies?",
                options: ["Right Hemisphere", "Left Hemisphere", "Brain Stem", "Pituitary Gland"],
                answer: 0,
                explanation: "The Right Hemisphere is brilliant at holistic perception—recognizing familiar faces, understanding 3D geometry, and hearing musical pitch!"
            },
            {
                q: "Is it true that you are strictly 'left-brained' or 'right-brained'?",
                options: ["False! Every normal thought requires both hemispheres working together as a team", "True, you only use one half of your brain", "True, scientists proved you use only 10% of your brain", "True, depending on whether you are good at math"],
                answer: 0,
                explanation: "That's a popular myth! Almost every activity—from singing a song to playing soccer or solving math—uses both hemispheres communicating constantly!"
            }
        ]
    },
    hemi_corpus_callosum: {
        questions: [
            {
                q: "What is the Corpus Callosum?",
                options: ["A massive bridge of 200 million nerve fibers connecting the left and right hemispheres", "A bone separating the eyes", "A fluid that cushions the brain", "A muscle that moves your scalp"],
                answer: 0,
                explanation: "The Corpus Callosum is a thick C-shaped band of more than 200 million axon cables that allows both hemispheres to share data instantly!"
            },
            {
                q: "How fast can signals cross between the hemispheres over the Corpus Callosum?",
                options: ["In just a few milliseconds (lightning speed)", "It takes about 30 minutes", "It takes overnight during sleep", "Once every month"],
                answer: 0,
                explanation: "Action potentials zip across the myelinated fibers of the Corpus Callosum in just a few thousandths of a second!"
            },
            {
                q: "In famous 'split-brain' psychology studies where the corpus callosum was severed, what did scientists discover?",
                options: ["Each hemisphere could process information independently without the other knowing", "The patients lost the ability to move", "The brain stopped functioning entirely", "The heart beat in reverse"],
                answer: 0,
                explanation: "Nobel Prize winner Roger Sperry found that each hemisphere has its own specialized perceptions, proving how essential the corpus callosum is for unified thought!"
            }
        ]
    }
};

// Aliases for legacy quiz calls
quizBank.frontal = quizBank.frontal_lobe;
quizBank.parietal = quizBank.parietal_lobe;
quizBank.occipital = quizBank.occipital_lobe;
quizBank.temporal = quizBank.temporal_lobe;
quizBank.cer = quizBank.cer_balance;
quizBank.stem = quizBank.stem_medulla;
quizBank.lobes = quizBank.frontal_lobe;

let currentQuizRegion = null;
let currentDifficulty = null;
let currentQuestionIndex = 0;
let currentScore = 0;
let currentQuizQuestions = [];

function startQuiz(region) {
    if (!quizBank[region]) return;
    
    currentQuizRegion = region;
    
    // Show Difficulty Selector first
    document.getElementById('quiz-difficulty-area').style.display = 'block';
    document.getElementById('quiz-content-area').style.display = 'none';
    document.getElementById('quiz-results-area').style.display = 'none';
    
    const modal = document.getElementById('quiz-modal');
    modal.classList.add('show');
}

window.loadQuizDifficulty = function(difficulty) {
    if (!isLoggedIn && !guestBypass) {
        window.tempQuizDifficulty = difficulty;
        document.getElementById('quiz-difficulty-area').style.display = 'none';
        document.getElementById('quiz-auth-prompt').style.display = 'block';
        return;
    }

    currentDifficulty = difficulty;
    currentQuestionIndex = 0;
    currentScore = 0;
    
    // Shuffle and pick 3 questions
    const bank = [...quizBank[currentQuizRegion][difficulty]];
    for (let i = bank.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bank[i], bank[j]] = [bank[j], bank[i]];
    }
    currentQuizQuestions = bank.slice(0, 3);
    
    let regionName = 'Brain Mastery';
    if (currentQuizRegion === 'frontal') regionName = 'Frontal Lobe';
    else if (currentQuizRegion === 'parietal') regionName = 'Parietal Lobe';
    else if (currentQuizRegion === 'occipital') regionName = 'Occipital Lobe';
    else if (currentQuizRegion === 'temporal') regionName = 'Temporal Lobe';
    else if (currentQuizRegion === 'stem') regionName = 'Brain Stem';
    else if (currentQuizRegion === 'cer') regionName = 'Cerebellum';
    
    const diffName = difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
    
    document.getElementById('quiz-region-badge').innerText = `${regionName} Quiz: ${diffName}`;
    
    // Transition UI
    document.getElementById('quiz-difficulty-area').style.display = 'none';
    document.getElementById('quiz-content-area').style.display = 'block';
    
    renderQuestion();
};

window.handleQuizAuth = function(action) {
    if (action === 'guest') {
        guestBypass = true;
        document.getElementById('quiz-auth-prompt').style.display = 'none';
        if (window.tempQuizDifficulty) loadQuizDifficulty(window.tempQuizDifficulty);
    } else if (action === 'login') {
        const quizModal = document.getElementById('quiz-modal');
        if (quizModal) quizModal.classList.remove('show');
        
        // Reset quiz modal state for next time
        document.getElementById('quiz-auth-prompt').style.display = 'none';
        document.getElementById('quiz-difficulty-area').style.display = 'block';
        
        const authModal = document.getElementById('auth-modal');
        if (authModal) authModal.classList.add('show');
    }
};

function renderQuestion() {
    const qData = currentQuizQuestions[currentQuestionIndex];
    
    document.getElementById('quiz-progress-text').innerText = `${currentQuestionIndex + 1} / ${currentQuizQuestions.length}`;
    document.getElementById('quiz-question-text').innerText = qData.q;
    
    const optionsContainer = document.getElementById('quiz-options');
    optionsContainer.innerHTML = '';
    
    qData.options.forEach((opt, idx) => {
        const btn = document.createElement('button');
        btn.className = 'quiz-option-btn';
        btn.innerHTML = `<span style="font-weight: bold; color: #94a3b8; width: 24px;">${String.fromCharCode(65 + idx)}</span> ${opt}`;
        btn.onclick = () => submitAnswer(idx, btn);
        optionsContainer.appendChild(btn);
    });
    
    document.getElementById('quiz-feedback-area').style.display = 'none';
}

function submitAnswer(selectedIndex, btnElement) {
    const optionsContainer = document.getElementById('quiz-options');
    Array.from(optionsContainer.children).forEach(btn => btn.disabled = true);
    
    const qData = currentQuizQuestions[currentQuestionIndex];
    const isCorrect = selectedIndex === qData.answer;
    
    if (isCorrect) {
        btnElement.classList.add('correct');
        currentScore++;
    } else {
        btnElement.classList.add('incorrect');
        optionsContainer.children[qData.answer].classList.add('correct');
    }
    
    const feedbackArea = document.getElementById('quiz-feedback-area');
    feedbackArea.style.display = 'block';
    
    const feedbackTitle = document.getElementById('quiz-feedback-title');
    feedbackTitle.innerText = isCorrect ? 'Correct!' : 'Incorrect';
    feedbackTitle.style.color = isCorrect ? '#10b981' : '#f43f5e';
    feedbackArea.style.borderLeftColor = isCorrect ? '#10b981' : '#f43f5e';
    
    document.getElementById('quiz-feedback-desc').innerText = qData.explanation;
}

document.addEventListener('DOMContentLoaded', () => {
    // Wire up 'Take Quiz' buttons
    document.querySelectorAll('.btn-take-quiz').forEach(btn => {
        btn.addEventListener('click', () => {
            const region = btn.getAttribute('data-region');
            startQuiz(region);
        });
    });
    
    // Wire up 'Next Question' button
    const btnNext = document.getElementById('btn-quiz-next');
    if (btnNext) {
        btnNext.addEventListener('click', () => {
            currentQuestionIndex++;
            if (currentQuestionIndex < currentQuizQuestions.length) {
                renderQuestion();
            } else {
                if (window.gameStats) {
                    window.gameStats.totalQuizzesTaken++;
                    if (currentScore === 3) window.gameStats.perfectQuizzes++;
                    if (currentDifficulty === 'hard') window.gameStats.hardQuizzesTaken++;
                }

                // Calculate Dynamic XP
                let earnedXP = 0;
                if (currentScore === 3) {
                    if (currentDifficulty === 'easy') earnedXP = 50;
                    else if (currentDifficulty === 'medium') earnedXP = 100;
                    else earnedXP = 150;
                } else if (currentScore === 2) {
                    if (currentDifficulty === 'easy') earnedXP = 40;
                    else if (currentDifficulty === 'medium') earnedXP = 75;
                    else earnedXP = 100;
                } else if (currentScore === 1) {
                    if (currentDifficulty === 'easy') earnedXP = 30;
                    else if (currentDifficulty === 'medium') earnedXP = 50;
                    else earnedXP = 50;
                }
                
                // Finish Quiz
                document.getElementById('quiz-content-area').style.display = 'none';
                document.getElementById('quiz-results-area').style.display = 'block';
                document.getElementById('quiz-score-text').innerText = `You scored ${currentScore} out of ${currentQuizQuestions.length}!`;
                document.getElementById('quiz-xp-reward').innerText = `+${earnedXP} XP Earned!`;
                
                // Award XP
                if (typeof addXP === 'function' && earnedXP > 0) {
                    const diffName = currentDifficulty.charAt(0).toUpperCase() + currentDifficulty.slice(1);
                    addXP(earnedXP, `Completed ${diffName} Quiz (${currentScore}/${currentQuizQuestions.length})`);
                }

                // If passed (score >= 2), mark current unit 100% complete and unlock the next unit!
                if (currentScore >= 2 && currentHubUnitKey) {
                    setUserUnitProgress(currentHubUnitKey, 100);
                    if (userStreak === 0) {
                        userStreak = 1;
                        saveUserStreak();
                    }
                    if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
                    if (typeof renderTrackNodes === 'function' && learningTracks[currentTrackKey]) {
                        renderTrackNodes(learningTracks[currentTrackKey]);
                    }
                }
            }
        });
    }
    
    // Wire up modal closing
    const btnClose = document.getElementById('close-quiz-modal');
    const btnFinish = document.getElementById('btn-quiz-finish');
    const btnProgress = document.getElementById('btn-quiz-progress');
    const modal = document.getElementById('quiz-modal');
    
    if (btnClose) btnClose.addEventListener('click', () => modal.classList.remove('show'));
    if (btnFinish) btnFinish.addEventListener('click', () => modal.classList.remove('show'));
    if (btnProgress) {
        btnProgress.addEventListener('click', () => {
            modal.classList.remove('show');
            const tabLearner = document.getElementById('tab-learner');
            if (tabLearner) {
                tabLearner.click(); // Trigger the tab switch
                if (window.gameStats) window.gameStats.achievementsViewed = true;
                if (typeof checkBadgeUnlocks === 'function') checkBadgeUnlocks();
            }
        });
    }
});

// =========================================================================
// --- 9. MULTI-TRACK LEARNING PATHS & ARCADE MINI-GAME ENGINES ---
// =========================================================================

// Audio Synthesizer Context for Web Audio Sound Effects
let audioCtx = null;
function playSynthesizedSound(type) {
    try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();

        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);

        const now = audioCtx.currentTime;

        if (type === 'slice') {
            // Bright sparkling chord
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(523.25, now); // C5
            osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.15); // C6
            gain.gain.setValueAtTime(0.2, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
            osc.start(now);
            osc.stop(now + 0.18);
        } else if (type === 'combo') {
            // High chime arpeggio
            osc.type = 'sine';
            osc.frequency.setValueAtTime(659.25, now); // E5
            osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.25); // E6
            gain.gain.setValueAtTime(0.3, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
            osc.start(now);
            osc.stop(now + 0.25);
        } else if (type === 'rhythm_hit') {
            // Punchy bass/synth kick
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(220, now);
            osc.frequency.exponentialRampToValueAtTime(55, now + 0.12);
            gain.gain.setValueAtTime(0.25, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            osc.start(now);
            osc.stop(now + 0.12);
        } else if (type === 'glitch') {
            // Buzzer error sound
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(120, now);
            osc.frequency.setValueAtTime(90, now + 0.1);
            gain.gain.setValueAtTime(0.2, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
            osc.start(now);
            osc.stop(now + 0.2);
        }
    } catch (e) {
        // Fallback silently if audio context unavailable
    }
}

// -------------------------------------------------------------
// -------------------------------------------------------------
// Learning Tracks Definition (4 Sections: Lobes, Cerebellum, Brain Stem, Dual Hemispheres)
// -------------------------------------------------------------
const learningTracks = {
    lobes: {
        id: 'lobes',
        title: '1. The Four Lobes: Command Centers',
        tag: 'Section 1 // The Four Lobes (4 Lessons)',
        tagBg: 'rgba(99, 102, 241, 0.12)',
        tagColor: '#6366f1',
        borderLeft: '#6366f1',
        desc: 'Master the 4 cerebral lobes: Frontal (CEO & Decisions), Parietal (Touch & Body GPS), Occipital (Vision & Optic Cable), and Temporal (Sound & Memory Vault).',
        nodes: [
            {
                unitKey: 'frontal_lobe',
                type: 'sprout',
                badgeText: 'Lesson 1 • The Boss',
                badgeBg: 'rgba(99, 102, 241, 0.12)',
                badgeColor: '#6366f1',
                title: 'Frontal Lobe: Decision Maker & Personality',
                desc: 'The CEO of your brain! Learn how planning ahead, solving math puzzles, self-control, and your personality work.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Frontal Quiz (+100 XP)']
            },
            {
                unitKey: 'parietal_lobe',
                type: 'ring',
                percent: '0%',
                badgeText: 'Lesson 2 • Touch & Space',
                badgeBg: 'rgba(139, 92, 246, 0.12)',
                badgeColor: '#7c3aed',
                title: 'Parietal Lobe: Touch Center & Body GPS',
                desc: 'How your skin talks to your brain, why your hands get huge brain space on the homunculus, and your hidden 6th sense.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Parietal Quiz (+100 XP)']
            },
            {
                unitKey: 'occipital_lobe',
                type: 'sprout',
                badgeText: 'Lesson 3 • Vision',
                badgeBg: 'rgba(236, 72, 153, 0.12)',
                badgeColor: '#db2777',
                title: 'Occipital Lobe: Vision & The Eye Cable',
                desc: 'How light enters your eyes, zips down the optic nerve (like an HDMI cable), and becomes the 3D world you see at the back of your head!',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Vision Quiz (+100 XP)']
            },
            {
                unitKey: 'temporal_lobe',
                type: 'gold',
                badgeText: 'Lesson 4 • Sound & Memory',
                badgeBg: 'rgba(16, 185, 129, 0.12)',
                badgeColor: '#059669',
                title: 'Temporal Lobe: Sound Studio & Memory Vault',
                desc: 'Hearing music, understanding language with Wernicke\'s area, and turning daily events into memories in the seahorse hippocampus!',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Memory Quiz (+100 XP)']
            }
        ]
    },
    cerebellum: {
        id: 'cerebellum',
        title: '2. Cerebellum: Balance & Coordination',
        tag: 'Section 2 // Cerebellum (3 Lessons)',
        tagBg: 'rgba(16, 185, 129, 0.12)',
        tagColor: '#059669',
        borderLeft: '#10b981',
        desc: 'Explore the "Little Brain" holding over half your neurons: balance on a skateboard, muscle memory routines, and movement autocorrect.',
        nodes: [
            {
                unitKey: 'cer_balance',
                type: 'sprout',
                badgeText: 'Lesson 1 • The Little Brain',
                badgeBg: 'rgba(16, 185, 129, 0.12)',
                badgeColor: '#059669',
                title: 'The Little Brain & Balance',
                desc: 'How the cerebellum packs 50 billion cells at the back of your skull to keep you upright and balanced on a balance beam or skateboard.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Balance Quiz (+100 XP)']
            },
            {
                unitKey: 'cer_muscle_memory',
                type: 'ring',
                percent: '0%',
                badgeText: 'Lesson 2 • Muscle Memory',
                badgeBg: 'rgba(139, 92, 246, 0.12)',
                badgeColor: '#7c3aed',
                title: 'Muscle Memory Vault: Riding a Bike',
                desc: 'Why you never forget how to ride a bicycle or play your favorite video game: storing physical routines into autopilot memory.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Memory Quiz (+100 XP)']
            },
            {
                unitKey: 'cer_coordination',
                type: 'gold',
                badgeText: 'Lesson 3 • Auto-Correct',
                badgeBg: 'rgba(245, 158, 11, 0.12)',
                badgeColor: '#d97706',
                title: 'Movement Auto-Correct & Fine Control',
                desc: 'How your cerebellum compares intended motion with actual motion in real-time, auto-correcting stumbles and smoothing shaky fingers.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Control Quiz (+100 XP)']
            }
        ]
    },
    stem: {
        id: 'stem',
        title: '3. Brain Stem: 24/7 Survival Engine',
        tag: 'Section 3 // Brain Stem (3 Lessons)',
        tagBg: 'rgba(244, 63, 94, 0.12)',
        tagColor: '#e11d48',
        borderLeft: '#f43f5e',
        desc: 'Discover your body\'s life autopilot: keeping you breathing while asleep, lightning-fast reflexes, and the brain\'s wakefulness dimmer switch.',
        nodes: [
            {
                unitKey: 'stem_medulla',
                type: 'sprout',
                badgeText: 'Lesson 1 • Life Autopilot',
                badgeBg: 'rgba(244, 63, 94, 0.12)',
                badgeColor: '#e11d48',
                title: 'Medulla Autopilot: Heartbeat & Breathing',
                desc: 'The vital core that beats your heart, inflates your lungs, and regulates blood pressure 24/7 without you ever thinking about it.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Medulla Quiz (+100 XP)']
            },
            {
                unitKey: 'stem_pons_midbrain',
                type: 'ring',
                percent: '0%',
                badgeText: 'Lesson 2 • The Bridge & Reflexes',
                badgeBg: 'rgba(59, 130, 246, 0.12)',
                badgeColor: '#2563eb',
                title: 'Pons & Midbrain: Relay Bridge & Fast Reflexes',
                desc: 'The relay bridge passing signals across the brain, plus instant emergency reflexes like ducking from a dodgeball and pupil constriction.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Reflex Quiz (+100 XP)']
            },
            {
                unitKey: 'stem_ras',
                type: 'gold',
                badgeText: 'Lesson 3 • The Dimmer Switch',
                badgeBg: 'rgba(245, 158, 11, 0.12)',
                badgeColor: '#d97706',
                title: 'Reticular Activating System: Focus & Alertness',
                desc: 'The brain\'s dimmer switch that turns on your consciousness when the alarm rings and filters out distracting background classroom noise.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Alertness Quiz (+100 XP)']
            }
        ]
    },
    hemispheres: {
        id: 'hemispheres',
        title: '4. Dual Hemispheres: Two Halves, One Team',
        tag: 'Section 4 // Dual Hemispheres (3 Lessons)',
        tagBg: 'rgba(6, 182, 212, 0.12)',
        tagColor: '#0891b2',
        borderLeft: '#06b6d4',
        desc: 'Explore contralateral wiring, left brain logic vs. right brain creativity, and the 200-million-fiber bridge that links them together.',
        nodes: [
            {
                unitKey: 'hemi_crossing',
                type: 'sprout',
                badgeText: 'Lesson 1 • The Great Crossing',
                badgeBg: 'rgba(168, 85, 247, 0.12)',
                badgeColor: '#9333ea',
                title: 'The Great Crossing: Left Brain, Right Hand',
                desc: 'Contralateral wiring: why the left hemisphere commands your right hand and leg, and the right hemisphere commands your left side!',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Crossing Quiz (+100 XP)']
            },
            {
                unitKey: 'hemi_specialization',
                type: 'ring',
                percent: '0%',
                badgeText: 'Lesson 2 • Brain Superpowers',
                badgeBg: 'rgba(16, 185, 129, 0.12)',
                badgeColor: '#059669',
                title: 'Left vs. Right Brain: Two Halves, One Team',
                desc: 'Debunking myths: how the left hemisphere excels at language & math logic, while the right hemisphere excels at spatial 3D shapes & music.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Specialization Quiz (+100 XP)']
            },
            {
                unitKey: 'hemi_corpus_callosum',
                type: 'gold',
                badgeText: 'Lesson 3 • The Super-Bridge',
                badgeBg: 'rgba(245, 158, 11, 0.12)',
                badgeColor: '#d97706',
                title: 'Corpus Callosum: 200-Million-Fiber Bridge',
                desc: 'The superhighway bridge of 200 million axon cables connecting both hemispheres so you can think and act with one unified mind.',
                count: '3 steps',
                activities: ['📖 3 Lesson Cards', '🔬 3D Brain Lab', '❓ Bridge Quiz (+100 XP)']
            }
        ]
    }
};

// Backward compatibility aliases
learningTracks.core = learningTracks.lobes;
learningTracks.parietal = learningTracks.lobes;
learningTracks.overview = learningTracks.lobes;

let currentTrackKey = 'lobes';

// Switch between learning tracks
window.switchLearningTrack = function(trackKey) {
    if (!learningTracks[trackKey]) return;
    currentTrackKey = trackKey;

    // Update Track Buttons Active State
    document.querySelectorAll('.track-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-track') === trackKey);
    });

    const track = learningTracks[trackKey];

    // Update Header Banner
    const bannerTag = document.getElementById('track-banner-tag');
    const bannerTitle = document.getElementById('track-banner-title');
    const bannerDesc = document.getElementById('track-banner-desc');
    const bannerBox = document.getElementById('track-header-banner');

    if (bannerTag) {
        bannerTag.innerText = track.tag;
        bannerTag.style.background = track.tagBg;
        bannerTag.style.color = track.tagColor;
    }
    if (bannerTitle) bannerTitle.innerText = track.title;
    if (bannerDesc) bannerDesc.innerText = track.desc;
    if (bannerBox) bannerBox.style.borderLeftColor = track.borderLeft;

    // Render Nodes Roadmap
    renderTrackNodes(track);
};

// Dynamically Render the Roadmap Nodes for the selected Track
function renderTrackNodes(track) {
    const container = document.getElementById('path-nodes-container');
    if (!container) return;

    container.innerHTML = '';

    track.nodes.forEach((node, index) => {
        const prog = getUserUnitProgress(node.unitKey);
        
        // Node is unlocked if it's the first node OR if the previous node in the sequence is 100% completed
        const isUnlocked = (index === 0) || (getUserUnitProgress(track.nodes[index - 1].unitKey) >= 100);
        const isLastNode = (index === track.nodes.length - 1);

        let badgeHtml = '';
        let stepClass = 'path-step-row';
        let badgeTag = '';
        let tagBg = '';
        let tagColor = '';

        if (!isUnlocked) {
            // LOCKED STATE
            stepClass += ' locked-step';
            badgeHtml = `
                <div class="path-node-btn hex-locked" onclick="openLessonHub('${node.unitKey}')" title="Complete previous unit to unlock">
                    <div class="hex-badge hex-locked">
                        <span class="hex-locked-icon">🔒</span>
                    </div>
                </div>
            `;
            badgeTag = `Unit ${index + 1} • Locked`;
            tagBg = '#f1f5f9';
            tagColor = '#94a3b8';
        } else if (prog >= 100) {
            // COMPLETED STATE
            if (isLastNode) {
                // Capstone Trophy
                badgeHtml = `
                    <div class="path-node-btn master-hex" onclick="openLessonHub('${node.unitKey}')" title="Mastery Achieved!">
                        <div class="hex-badge hex-gold-badge">
                            <span class="hex-trophy-icon">🏆</span>
                        </div>
                    </div>
                `;
                badgeTag = `Unit ${index + 1} • Capstone Mastered`;
                tagBg = 'rgba(245, 158, 11, 0.15)';
                tagColor = '#d97706';
            } else {
                // Purple Checkmark (matching image)
                badgeHtml = `
                    <div class="path-node-btn completed-hex" onclick="openLessonHub('${node.unitKey}')" title="Unit Completed!">
                        <div class="hex-badge hex-purple">
                            <svg class="hex-check-icon" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="20 6 9 17 4 12"></polyline>
                            </svg>
                        </div>
                    </div>
                `;
                badgeTag = `Unit ${index + 1} • Completed`;
                tagBg = 'rgba(168, 85, 247, 0.15)';
                tagColor = '#9333ea';
            }
        } else if (prog >= 50) {
            // 50% PROGRESS RING (matching image)
            stepClass += ' active-step';
            badgeHtml = `
                <div class="path-node-btn inprogress-hex" onclick="openLessonHub('${node.unitKey}')" title="In Progress (50%)">
                    <div class="hex-badge hex-ring-container">
                        <div class="hex-ring-bg"></div>
                        <div class="hex-ring-fill"></div>
                        <span class="hex-percent-text">50%</span>
                    </div>
                </div>
            `;
            badgeTag = `Unit ${index + 1} • In Progress (50%)`;
            tagBg = 'rgba(16, 185, 129, 0.15)';
            tagColor = '#059669';
        } else {
            // UNLOCKED AT 0% (Fresh start or newly unlocked)
            stepClass += ' active-step';
            badgeHtml = `
                <div class="path-node-btn unlocked-hex" onclick="openLessonHub('${node.unitKey}')" title="Start Here (0%)">
                    <div class="hex-badge hex-sprout-badge">
                        <span class="hex-sprout-icon">🌱</span>
                    </div>
                </div>
            `;
            badgeTag = (index === 0) ? `Unit 1 • Start Here (0%)` : `Unit ${index + 1} • Unlocked (0%)`;
            tagBg = 'rgba(59, 130, 246, 0.15)';
            tagColor = '#2563eb';
        }

        const activitiesHtml = node.activities.map(act => `<span class="meta-pill">${act}</span>`).join(' ');

        const rowHtml = `
            <div class="${stepClass}" data-unit="${node.unitKey}">
                ${badgeHtml}
                <div class="path-node-card" onclick="openLessonHub('${node.unitKey}')">
                    <div class="path-card-top">
                        <span class="path-card-tag" style="background: ${tagBg}; color: ${tagColor};">${badgeTag}</span>
                        <span class="path-card-count">${node.count}</span>
                    </div>
                    <h3 class="path-card-title">${node.title}</h3>
                    <p class="path-card-desc">${node.desc}</p>
                    <div class="path-card-meta">
                        ${activitiesHtml}
                    </div>
                </div>
            </div>
        `;

        container.insertAdjacentHTML('beforeend', rowHtml);
    });
}

// -------------------------------------------------------------
// Detailed Unit Data (Middle-School Friendly Lesson Cards - Gizmo Style)
// -------------------------------------------------------------
const unitData = {
    // --- SECTION 1: THE FOUR LOBES (4 LESSONS) ---
    frontal_lobe: {
        id: 'frontal_lobe',
        title: 'Frontal Lobe: Decision Maker & Personality',
        badge: 'Lesson 1 • The Boss',
        status: 'Start Here (0%)',
        icon: '🧠',
        region3D: 'frontal',
        quizKey: 'frontal_lobe',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What is the main superpower of the Frontal Lobe?',
                conceptTag: 'Executive Decisions & Focus',
                mascotText: 'The <strong>frontal lobe</strong> sits right behind your forehead and acts as the CEO and captain of your brain. Whenever you organize your backpack, plan your weekend, solve a math puzzle, or choose what to wear, your frontal lobe takes command!',
                badgeIcon: '🧠',
                term: 'Executive Function',
                termDef: 'Executive functions are the mental control skills you use to set goals, stay focused, plan ahead, and solve problems.',
                breakdown: 'The word comes from Latin <em>exsequi</em> (to follow through and carry out commands). That is why the head of a company is called an executive!',
                analogy: 'Think of your frontal lobe like the air traffic controller at a busy airport—making sure all your thoughts take off and land smoothly.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'How does the Frontal Lobe help you in class?',
                conceptTag: 'Impulse Control & Speech',
                mascotText: 'When you feel like blurting out an answer in class or grabbing the last cookie, but you pause and wait your turn, that is your frontal lobe using <strong>impulse control</strong>. It also houses Broca\'s area, which commands your tongue and lips to speak words out loud!',
                badgeIcon: '🛑',
                term: 'Impulse Control (Self-Control)',
                termDef: 'Impulse control is your brain\'s mental brake pedal that lets you stop, think about consequences, and choose good actions.',
                breakdown: 'Your prefrontal cortex keeps growing and wiring new connections until you are about 25 years old! That is why self-control gets easier as you grow.',
                analogy: 'In famous psychology experiments, kids who could wait patiently for a second marshmallow used their frontal lobe to resist temptation!',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'Where does the Frontal Lobe sit in 3D space?',
                conceptTag: 'Front Third of the Cortex',
                mascotText: 'Your frontal lobe makes up nearly one-third of your entire cerebral cortex! Click below to enter the 3D Brain Model Lab. Rotate the 360° brain model, zoom in on the frontal ridges, and see how it crowns your forehead.',
                badgeIcon: '🔬',
                term: 'Prefrontal Cortex',
                termDef: 'The very front part of the frontal lobe that shapes your unique personality, moral choices, and long-term dreams.',
                breakdown: 'The primary motor strip runs right along the back edge of the frontal lobe, sending electrical commands down to your muscles!',
                analogy: 'Step into the 3D Neural Sandbox to rotate 360°, inspect the frontal lobe in full view, and earn +50 XP!',
                has3DCallout: true
            }
        ]
    },
    parietal_lobe: {
        id: 'parietal_lobe',
        title: 'Parietal Lobe: Touch Center & Body GPS',
        badge: 'Lesson 2 • Touch & Space',
        status: 'Unlocked',
        icon: '🤚',
        region3D: 'parietal',
        quizKey: 'parietal_lobe',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What is the main superpower of the Parietal Lobe?',
                conceptTag: 'Touch Center & Body GPS',
                mascotText: 'The <strong>parietal lobe</strong> sits near the top and upper back of your head. Millions of touch sensors in your skin send electrical signals up your spinal cord to the somatosensory strip, letting you feel soft puppy fur, freezing ice cubes, or warm sunshine.',
                badgeIcon: '🤚',
                term: 'Somatosensory Cortex',
                termDef: 'The touch headquarters strip in the parietal lobe that processes pressure, vibration, warmth, cold, and texture from your skin.',
                breakdown: 'The word breaks down as <em>soma-</em> (body) and <em>sensory</em> (feeling), meaning the sense of your physical body!',
                analogy: 'Your skin is packed with tiny sensors that send high-speed text messages to your parietal lobe every time you touch a surface.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'How can you touch your nose in the dark?',
                conceptTag: 'Proprioception (6th Sense)',
                mascotText: 'Close your eyes and touch your nose with your index finger! How did you do that without looking? That is thanks to <strong>proprioception</strong>—your body\'s built-in 3D GPS! Sensors inside your muscles and joints constantly report their exact position.',
                badgeIcon: '📍',
                term: 'Proprioception (Body GPS)',
                termDef: 'Your hidden 6th sense that lets your brain know where your arms, legs, and fingers are located without looking at them.',
                breakdown: 'From Latin <em>proprius</em> (one\'s own) and <em>perception</em> (awareness)—literally the awareness of your own body in space!',
                analogy: 'Like the GPS tracking blue dot on a phone map, your parietal lobe constantly plots your body\'s coordinates in 3D space.',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'Which body parts get the most brain real estate?',
                conceptTag: 'Hands & Lips Homunculus',
                mascotText: 'Inside your parietal lobe is a body map called the sensory homunculus. Because your fingertips and lips have thousands of touch sensors squeezed together, your brain gives them gigantic VIP space on the map!',
                badgeIcon: '🗺️',
                term: 'Sensory Homunculus',
                termDef: 'A map of the body inside the brain where sensitive parts like fingertips and lips are drawn huge, while your back is tiny.',
                breakdown: '<em>Homunculus</em> is Latin for \'little person\'. It shows how your brain views your body\'s touch sensitivity!',
                analogy: 'You can easily read tiny Braille dots with your fingertips, but your elbow can barely tell if a pencil is dull or sharp.',
                has3DCallout: true
            }
        ]
    },
    occipital_lobe: {
        id: 'occipital_lobe',
        title: 'Occipital Lobe: Vision & The Eye Cable',
        badge: 'Lesson 3 • Vision',
        status: 'Unlocked',
        icon: '👁️',
        region3D: 'occipital',
        quizKey: 'occipital_lobe',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'Where is the vision center of your brain located?',
                conceptTag: 'At the Very Back of Your Skull',
                mascotText: 'Even though your eyes are on the front of your face, the part of your brain that actually sees is located at the very back of your head: the <strong>occipital lobe</strong>! Your eyes act like camera lenses capturing raw light, but the occipital lobe builds the colorful 3D movie you experience.',
                badgeIcon: '👁️',
                term: 'Primary Visual Cortex (V1)',
                termDef: 'The visual decoding computer at the back of the brain that turns raw light impulses into lines, edges, colors, and motion.',
                breakdown: 'The word comes from Latin <em>occiput</em> (the back part of the skull). That is why it sits right above your neck!',
                analogy: 'Your eyeball is like a smartphone camera lens, but the occipital lobe is the supercomputer graphics card that renders the screen!',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'How does video data travel from eye to brain?',
                conceptTag: 'Optic Nerve (HDMI Cable)',
                mascotText: 'Light hits your retina, where photoreceptor cells (rods for shadows, cones for color) turn photons into electricity. These signals shoot down the <strong>optic nerve</strong>—acting just like a high-speed fiber-optic HDMI cable—straight to the occipital lobe in milliseconds!',
                badgeIcon: '🔌',
                term: 'Optic Nerve',
                termDef: 'A thick cable bundling over 1 million nerve fibers that carries high-definition visual signals from the eye to the visual cortex.',
                breakdown: 'From Greek <em>optikos</em> (relating to sight). Over 1 million fibers stream 60+ frames per second of visual telemetry!',
                analogy: 'Think of plugging an HDMI cable from a video console into a monitor—the optic nerve plugs your eyes directly into the occipital screen!',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'Why do you "see stars" after bumping your head?',
                conceptTag: 'Mechanical Neuron Sparks',
                mascotText: 'If you have ever bumped the back of your head and \'seen stars\', that is because the physical impact mechanically jostled the occipital lobe, causing visual cells to accidentally flash phantom sparks of light! In 3D, observe how the occipital lobe sits right above the neck.',
                badgeIcon: '⭐',
                term: 'Visual Phosphenes (Seeing Stars)',
                termDef: 'Flashes of light perceived without actual light entering the eye, caused by physical pressure or stimulation on the occipital lobe.',
                breakdown: 'Visual signals split into two highways: the \'What\' pathway (naming objects) and the \'Where\' pathway (tracking movement).',
                analogy: 'Step into the 3D Brain Sandbox to inspect the occipital lobe at the back of the skull!',
                has3DCallout: true
            }
        ]
    },
    temporal_lobe: {
        id: 'temporal_lobe',
        title: 'Temporal Lobe: Sound Studio & Memory Vault',
        badge: 'Lesson 4 • Sound & Memory',
        status: 'Unlocked',
        icon: '👂',
        region3D: 'temporal',
        quizKey: 'temporal_lobe',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What is the main superpower of the Temporal Lobe?',
                conceptTag: 'Hearing, Language & Memory',
                mascotText: 'Sitting right behind your temples and ears on both sides of your head, the <strong>temporal lobes</strong> act as your brain\'s sound studio and memory maker. Whenever you enjoy music, recognize a friend\'s voice, or remember what you did yesterday, your temporal lobes are hard at work!',
                badgeIcon: '👂',
                term: 'Auditory Cortex',
                termDef: 'The sound-processing center in the temporal lobe that decodes sound waves into musical pitch, loudness, rhythm, and speech.',
                breakdown: 'Named from Latin <em>tempora</em> (the temples of the head, beside your ears where gray hair often appears first over time!).',
                analogy: 'Like a music studio sound engineer, your auditory cortex filters frequencies so you can pick out individual instruments in a song.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'Which structure turns daily events into memories?',
                conceptTag: 'Hippocampus Memory Vault',
                mascotText: 'Tucked deep inside each temporal lobe is a curved structure called the <strong>hippocampus</strong>. It acts like your brain\'s Save Button! It takes daily experiences and converts them into long-term memories that you can recall years later.',
                badgeIcon: '💾',
                term: 'Hippocampus',
                termDef: 'The seahorse-shaped memory engine that converts short-term experiences into permanent long-term memory files.',
                breakdown: 'Named from Greek <em>hippos</em> (horse) and <em>kampos</em> (sea monster) because anatomists thought it looked exactly like a cute little seahorse!',
                analogy: 'Without your hippocampus, your life would be like a computer that never hits Save—every memory would disappear after a few minutes!',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'How do you understand spoken sentences?',
                conceptTag: 'Wernicke\'s Speech Decoder',
                mascotText: 'When someone speaks to you, sound waves enter your ears, and <strong>Wernicke\'s area</strong> in the left temporal lobe translates those sounds into words that make sense. It also has the fusiform face area, which recognizes friends\' faces in a tenth of a second!',
                badgeIcon: '🗣️',
                term: 'Wernicke\'s Area',
                termDef: 'The language comprehension center that decodes speech sounds into meaningful words and sentences.',
                breakdown: 'Named after doctor Carl Wernicke. If this area is injured, people can hear sounds fine, but spoken words sound like alien gibberish!',
                analogy: 'Like instant language subtitle software running in the background of every conversation you have.',
                has3DCallout: true
            }
        ]
    },

    // --- SECTION 2: CEREBELLUM (3 LESSONS) ---
    cer_balance: {
        id: 'cer_balance',
        title: 'The Little Brain & Balance',
        badge: 'Lesson 1 • The Little Brain',
        status: 'Unlocked',
        icon: '⚖️',
        region3D: 'cerebellum',
        quizKey: 'cer_balance',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'Why is the Cerebellum called the "Little Brain"?',
                conceptTag: 'The "Little Brain" (50% of Neurons)',
                mascotText: 'Tucked neatly at the lower back of your skull under the main brain is the <strong>cerebellum</strong>. Even though it takes up only 10% of your brain\'s volume, it packs more than 50% of all the neurons in your entire body—over 50 billion cells!',
                badgeIcon: '⚖️',
                term: 'Cerebellum',
                termDef: 'The densely folded brain structure at the lower back of your skull responsible for balance, posture, and coordination.',
                breakdown: 'The word is Latin for \'Little Brain\' (cerebrum = brain, -ellum = diminutive little). It looks like a miniature, tightly folded brain!',
                analogy: 'Like a high-density microchip packed with billions of tiny processors working in parallel.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'How does the Cerebellum keep you upright?',
                conceptTag: 'Inner-Ear Balance Gyroscope',
                mascotText: 'When you balance on one foot, skateboard down a ramp, or walk on a narrow curb, your cerebellum receives fluid balance signals from your inner ears and instantly tightens your core and ankle muscles to stop you from falling.',
                badgeIcon: '🏄',
                term: 'Vestibular Integration',
                termDef: 'Combining balance signals from fluid in your inner ear canals with eye vision to maintain upright posture.',
                breakdown: 'The cerebellum recalculates your body balance dozens of times per second so you stay stable on uneven ground.',
                analogy: 'Just like the electronic gyroscopes that keep a Segway, hoverboard, or drone perfectly level in the air.',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'What special tree-like cells power the Cerebellum?',
                conceptTag: 'Purkinje Tree Cells',
                mascotText: 'Inside the cerebellar cortex are majestic fan-shaped cells called <strong>Purkinje cells</strong>. Each single Purkinje cell has tree-like branches that receive up to 200,000 signals at once to calculate smooth motion! Inspect the cerebellum in 3D.',
                badgeIcon: '🌳',
                term: 'Purkinje Neurons',
                termDef: 'Large, intricately branched neurons in the cerebellum that synthesize thousands of sensory inputs to coordinate muscle timing.',
                breakdown: 'Named after Czech scientist Jan Purkyně who discovered them in 1837 using early microscopes.',
                analogy: 'Imagine a tree with 200,000 leaves, where every single leaf is an antenna listening for balance updates!',
                has3DCallout: true
            }
        ]
    },
    cer_muscle_memory: {
        id: 'cer_muscle_memory',
        title: 'Muscle Memory Vault: Riding a Bike',
        badge: 'Lesson 2 • Muscle Memory',
        status: 'Unlocked',
        icon: '🚲',
        region3D: 'cerebellum',
        quizKey: 'cer_muscle_memory',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What is muscle memory and where is it stored?',
                conceptTag: 'Procedural Autopilot Vault',
                mascotText: 'Remember when learning to ride a bicycle was terrifying and wobbly? Today, you can hop on and pedal without thinking about your balance at all. That is <strong>procedural muscle memory</strong>, and it is stored right inside your cerebellum!',
                badgeIcon: '🚲',
                term: 'Procedural Muscle Memory',
                termDef: 'Physical skills stored in the brain through practice that can be performed automatically without conscious effort.',
                breakdown: 'Your muscles don\'t actually have memories—the memories are neural patterns locked safely inside your cerebellar circuits!',
                analogy: 'Like downloading an automatic script or macro on a computer that runs the whole routine with one click.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'Why does repetition make you a master?',
                conceptTag: 'Myelinated Practice Circuits',
                mascotText: 'When you shoot basketball free throws, play guitar chords, or type on a keyboard repeatedly, you are training cerebellar circuits. Each practice repetition wraps neural wires in myelin insulation, making the signal travel up to 100 times faster!',
                badgeIcon: '🎯',
                term: 'Neural Myelination',
                termDef: 'The process where repeated practice wraps nerve pathways in protective insulation, making physical actions lightning fast.',
                breakdown: 'Turning conscious thinking (which is slow) into automatic cerebellar reflexes (which are instantaneous).',
                analogy: 'Practice turns a bumpy, slow dirt path through the woods into a super-smooth 8-lane concrete highway!',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'Why do you never forget how to swim?',
                conceptTag: 'Permanent Cerebellar Vault',
                mascotText: 'Unlike facts or phone numbers that you might forget over summer vacation, procedural muscle memories in the cerebellum are extraordinarily durable. Even after 10 years without swimming or ice skating, your cerebellum remembers instantly!',
                badgeIcon: '🏊',
                term: 'Long-Term Motor Retention',
                termDef: 'The extraordinary permanence of motor skills stored in the cerebellum that resist forgetting for decades.',
                breakdown: 'Motor skills are stored in deep cerebellar nuclei that stay safe even when other conscious memories fade.',
                analogy: 'Step into the 3D model to inspect where your muscle memory vault sits in the back of your brain!',
                has3DCallout: true
            }
        ]
    },
    cer_coordination: {
        id: 'cer_coordination',
        title: 'Movement Auto-Correct & Fine Control',
        badge: 'Lesson 3 • Auto-Correct',
        status: 'Unlocked',
        icon: '🎮',
        region3D: 'cerebellum',
        quizKey: 'cer_coordination',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'How does the Cerebellum auto-correct your body?',
                conceptTag: 'Real-Time Movement Auto-Correct',
                mascotText: 'Whenever you reach out to catch a ball, your frontal lobe sends the main command, but your <strong>cerebellum</strong> acts like real-time movement auto-correct! It compares what your brain intended to do with where your hand actually moved, fixing errors on the fly.',
                badgeIcon: '🎯',
                term: 'Motor Error Correction',
                termDef: 'The cerebellum\'s continuous loop of comparing intended motion with actual sensory feedback and correcting stumbles.',
                breakdown: 'If your foot trips slightly on a stair, your cerebellum fires an emergency correction before you even realize you tripped!',
                analogy: 'Just like text auto-correct fixes misspelled words before you send a message, your cerebellum fixes jerky movements before you stumble.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'Why don\'t you smash a glass when grabbing it?',
                conceptTag: 'Millisecond Deceleration',
                mascotText: 'When you reach for a cup of water, your arm moves fast toward it, but smoothly decelerates right before touching it so you don\'t knock it over! Your cerebellum calculates the exact millisecond to fire opposing braking muscles.',
                badgeIcon: '🛑',
                term: 'Motor Deceleration Timing',
                termDef: 'The precision timing of braking muscle contractions that brings reaching limbs to a smooth, gentle stop.',
                breakdown: 'Without cerebellar timing (a condition called dysmetria), people either stop too short or slam past their target.',
                analogy: 'Like the anti-lock braking system (ABS) in an electric car that brings you to a silky smooth stop at a red light.',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'How do you do fine finger movements?',
                conceptTag: 'Fine Motor Micro-Adjustments',
                mascotText: 'Writing neat cursive with a pencil, threading a needle, or aiming with pinpoint precision in a video game requires hundreds of tiny finger muscles coordinating together. Click below to inspect the cerebellum in 3D!',
                badgeIcon: '✏️',
                term: 'Fine Motor Control',
                termDef: 'The coordination of small muscle movements in fingers, toes, and wrists for delicate precision tasks.',
                breakdown: 'The cerebellum also helps coordinate rapid sequences of thoughts, language rhythms, and puzzle solving!',
                analogy: 'Step into the 3D Brain Lab to test and rotate the cerebellum in 360°!',
                has3DCallout: true
            }
        ]
    },

    // --- SECTION 3: BRAIN STEM (3 LESSONS) ---
    stem_medulla: {
        id: 'stem_medulla',
        title: 'Medulla Autopilot: Heartbeat & Breathing',
        badge: 'Lesson 1 • Life Autopilot',
        status: 'Unlocked',
        icon: '⚡',
        region3D: 'brainstem',
        quizKey: 'stem_medulla',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What does the Medulla Oblongata control?',
                conceptTag: 'Heartbeat & Breathing Autopilot',
                mascotText: 'At the very base of your brain stem, connecting your skull to your spinal cord, is the <strong>medulla oblongata</strong>. It is your body\'s 24/7 life-support autopilot! It keeps your heart beating, your lungs breathing, and blood flowing day and night.',
                badgeIcon: '❤️',
                term: 'Medulla Oblongata',
                termDef: 'The vital lower brain stem structure that automatically regulates heartbeat, breathing, and blood pressure 24/7.',
                breakdown: 'The word is Latin for \'prolonged marrow\'. It is the oldest and most vital survival computer in the human body.',
                analogy: 'Like the flight computer on a spacecraft that keeps life support, oxygen tanks, and fuel pumps running automatically.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'Why don\'t you have to remember to breathe while asleep?',
                conceptTag: 'Autonomic CO2 Sensors',
                mascotText: 'Your medulla contains chemical sensors that constantly test the amount of carbon dioxide in your blood. When you fall asleep, it automatically commands your diaphragm muscle to inhale fresh oxygen and exhale carbon dioxide without a single conscious thought!',
                badgeIcon: '🫁',
                term: 'Respiratory Center',
                termDef: 'The autonomic cluster of neurons in the medulla that rhythmically triggers breaths based on blood gas levels.',
                breakdown: 'Part of the autonomic (automatic) nervous system that governs all internal organs without conscious attention.',
                analogy: 'Like a smart home thermostat that automatically turns on the furnace the second the temperature dips!',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'What protective reflexes does the Medulla run?',
                conceptTag: 'Coughing, Sneezing & Swallowing',
                mascotText: 'If a crumb goes down the wrong tube or dust tickles your nose, your medulla fires explosive protective reflexes: coughing at up to 50 mph or sneezing at up to 100 mph to clear your airways instantly! Inspect the medulla in 3D.',
                badgeIcon: '🤧',
                term: 'Protective Airway Reflexes',
                termDef: 'Rapid involuntary motor programs (coughing, sneezing, swallowing, vomiting) that protect your lungs and throat from harm.',
                breakdown: 'These reflexes fire in under 30 milliseconds—faster than any conscious thought could react!',
                analogy: 'Explore the medulla at the base of the brain in the 3D sandbox!',
                has3DCallout: true
            }
        ]
    },
    stem_pons_midbrain: {
        id: 'stem_pons_midbrain',
        title: 'Pons & Midbrain: Relay Bridge & Fast Reflexes',
        badge: 'Lesson 2 • Bridge & Reflexes',
        status: 'Unlocked',
        icon: '🌉',
        region3D: 'brainstem',
        quizKey: 'stem_pons_midbrain',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What is the Pons and what does it do?',
                conceptTag: 'The Great Communications Bridge',
                mascotText: 'Sitting right above the medulla is a rounded bulge called the <strong>pons</strong>. It serves as the great neural bridge connecting the cerebral cortex, the cerebellum, and the spinal cord, relaying millions of movement commands every second.',
                badgeIcon: '🌉',
                term: 'The Pons',
                termDef: 'The brain stem bridge that relays signals between the cerebrum and cerebellum, and coordinates facial sensation and sleep.',
                breakdown: 'Pons is the literal Latin word for \'Bridge\'. It looks like a thick suspension bridge spanning across the brain stem!',
                analogy: 'Like the Golden Gate Bridge carrying traffic between two major cities, the pons carries data across brain hemispheres.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'How do you duck when a ball flies at your face?',
                conceptTag: 'Midbrain Lightning Reflexes',
                mascotText: 'At the top of the brain stem sits the <strong>midbrain</strong>. When someone throws a dodgeball at your head or a loud fire alarm blares, your midbrain\'s superior and inferior colliculi make you duck, blink, and turn toward the danger before you even consciously think!',
                badgeIcon: '⚡',
                term: 'Midbrain Orienting Reflexes',
                termDef: 'Subcortical reflexes that automatically direct your head, neck, and eyes toward sudden visual or auditory threats.',
                breakdown: 'These reflexes take less than 40 milliseconds—twice as fast as a conscious voluntary reaction!',
                analogy: 'Like the auto-dodge safety sensor on modern cars that slams the brakes before the driver spots an obstacle.',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'Why don\'t you physically act out your dreams?',
                conceptTag: 'REM Sleep Motor Paralysis',
                mascotText: 'During vivid dreaming in REM sleep, your brain is wildly active. To keep you safe, the pons sends a gentle chemical signal that temporarily relaxes and locks your large voluntary muscles so you don\'t jump out of bed! Inspect the pons and midbrain in 3D.',
                badgeIcon: '😴',
                term: 'REM Atonia (Sleep Paralysis)',
                termDef: 'The safe, temporary paralysis of voluntary muscles commanded by the pons during dreaming to prevent sleepwalking.',
                breakdown: 'The word atonia means \'without muscle tone\'—a built-in safety lock that turns off the moment you wake up.',
                analogy: 'Like putting your game controller on safety lock while watching a cutscene so your character stays still!',
                has3DCallout: true
            }
        ]
    },
    stem_ras: {
        id: 'stem_ras',
        title: 'Reticular Activating System: Focus & Alertness',
        badge: 'Lesson 3 • The Dimmer Switch',
        status: 'Unlocked',
        icon: '💡',
        region3D: 'brainstem',
        quizKey: 'stem_ras',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What is the Reticular Activating System (RAS)?',
                conceptTag: 'The Consciousness Dimmer Switch',
                mascotText: 'Running right up the core of your brain stem is a network of neurons called the <strong>Reticular Activating System (RAS)</strong>. It acts like your brain\'s master light dimmer switch—dialing up alertness when you wake up, and dialing it down when you go to sleep.',
                badgeIcon: '💡',
                term: 'Reticular Activating System (RAS)',
                termDef: 'A neural network in the brain stem that regulates wakefulness, arousal, and filters incoming sensory data.',
                breakdown: '<em>Reticular</em> comes from Latin <em>reticulum</em> (a fine net), because its neurons form an intricate web across the brain stem.',
                analogy: 'Like the brightness dimmer switch on a bedroom wall that slowly brightens the room when the morning alarm rings.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'How does the RAS help you focus in class?',
                conceptTag: 'Sensory Noise Filter',
                mascotText: 'Right now, your socks touch your toes, your clothes touch your skin, and fluorescent lights hum overhead. Why aren\'t you distracted? Because your RAS filters out 99% of predictable background noise so your cortex can focus on reading this card!',
                badgeIcon: '🎧',
                term: 'Sensory Gating (Filtering)',
                termDef: 'The ability of the RAS to block repetitive, unimportant background sensory signals from distracting conscious awareness.',
                breakdown: 'Without sensory gating, you would feel every thread of your clothes and hear every fan motor at maximum volume all day!',
                analogy: 'Acts like high-end noise-canceling headphones for your brain, silencing background hum so you hear the teacher.',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'Why do you hear your name across a noisy room?',
                conceptTag: 'The Cocktail Party Effect',
                mascotText: 'Even in a crowded, shouting cafeteria, if someone whispers your name, your ears perk up immediately! Known as the <strong>Cocktail Party Effect</strong>, your RAS acts as a smart filter, instantly alerting your cortex when crucial personal signals appear. Explore the RAS in 3D!',
                badgeIcon: '📢',
                term: 'Cocktail Party Effect',
                termDef: 'The brain\'s ability to focus on a single speaker or hear a personally relevant word (like your name) across a noisy room.',
                breakdown: 'Demonstrates how the brain stem works intimately with the cerebral cortex to prioritize important information.',
                analogy: 'Click to explore the brain stem in the 3D model, rotate 360°, and take the quiz!',
                has3DCallout: true
            }
        ]
    },

    // --- SECTION 4: DUAL HEMISPHERES (3 LESSONS) ---
    hemi_crossing: {
        id: 'hemi_crossing',
        title: 'The Great Crossing: Left Brain, Right Hand',
        badge: 'Lesson 1 • The Great Crossing',
        status: 'Unlocked',
        icon: '🔀',
        region3D: 'frontal',
        quizKey: 'hemi_crossing',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What is contralateral wiring in the brain?',
                conceptTag: 'Left Brain Commands Right Body',
                mascotText: 'One of the coolest design features of your nervous system is <strong>contralateral wiring</strong>: your left cerebral hemisphere controls the right side of your body, while your right hemisphere controls the left side! When you kick a ball with your right foot, your left brain sent the command.',
                badgeIcon: '🔀',
                term: 'Contralateral Control',
                termDef: 'The wiring arrangement where each cerebral hemisphere commands muscles and receives sensory data from the opposite side of the body.',
                breakdown: 'The word comes from Latin <em>contra-</em> (opposite) and <em>lateral</em> (side)—literally \'opposite-sided\' control!',
                analogy: 'Like crossed wires connecting the left joystick to the right motor, creating balanced cross-body coordination.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'Where do the motor nerve cables cross over?',
                conceptTag: 'Pyramidal Decussation in Stem',
                mascotText: 'As motor nerve cables leave your frontal cortex and travel down through the lower brain stem, over 85% of them cross over at a spot called the <strong>pyramidal decussation</strong>. From there, they run down the opposite side of your spinal cord to your hands and legs!',
                badgeIcon: '🛣️',
                term: 'Pyramidal Decussation',
                termDef: 'The crossing of motor nerve fibers at the base of the medulla where commands cross over to the opposite side.',
                breakdown: 'Decussation comes from the Roman numeral X (<em>decussis</em>), because the nerve bundles physically form an \'X\' shape as they cross!',
                analogy: 'Like a cloverleaf highway interchange where north and south traffic lanes swap sides without stopping.',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'How can you test contralateral wiring?',
                conceptTag: 'Dual Sensor Telemetry & 3D Lab',
                mascotText: 'In our hardware lab, covering the Left photoresistor sensor sends sensory flares straight to the Right hemisphere in 3D! Click below to enter the 3D model, rotate 360°, and inspect how both hemispheres link with the brain stem.',
                badgeIcon: '💡',
                term: 'Hemispheric Telemetry',
                termDef: 'Real-time observation of electrical signal crossing between sensors and opposite cerebral hemispheres.',
                breakdown: 'Vision crosses too! The optic chiasm crosses half of each eye\'s visual field over to the opposite visual cortex.',
                analogy: 'Step into the 3D Brain Lab to test and rotate both hemispheres in 360°!',
                has3DCallout: true
            }
        ]
    },
    hemi_specialization: {
        id: 'hemi_specialization',
        title: 'Left vs. Right Brain: Two Halves, One Team',
        badge: 'Lesson 2 • Brain Superpowers',
        status: 'Unlocked',
        icon: '🌓',
        region3D: 'temporal',
        quizKey: 'hemi_specialization',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What does the Left Hemisphere specialize in?',
                conceptTag: 'Language, Math & Step-by-Step Logic',
                mascotText: 'In about 95% of people, the <strong>left hemisphere</strong> is the master of language, grammar, reading words, solving math equations, and step-by-step analytical reasoning. It houses Broca\'s area for speaking and Wernicke\'s area for understanding vocabulary.',
                badgeIcon: '📐',
                term: 'Left Hemisphere Specialization',
                termDef: 'The tendency of the left brain half to handle sequential logic, language production, grammar, and arithmetic calculations.',
                breakdown: 'The left hemisphere breaks complex problems down into step-by-step linear pieces, like solving an equation or writing an essay.',
                analogy: 'Like an analytical detective with a notepad, carefully checking off facts and evidence one clue at a time.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'What does the Right Hemisphere specialize in?',
                conceptTag: 'Faces, 3D Space & Music',
                mascotText: 'The <strong>right hemisphere</strong> specializes in holistic and spatial superpowers! It excels at recognizing familiar faces in a crowd, understanding 3D geometry and maps, hearing musical harmonies, and grasping the emotional tone of voice.',
                badgeIcon: '🎨',
                term: 'Right Hemisphere Specialization',
                termDef: 'The tendency of the right brain half to handle holistic patterns, spatial 3D visualization, facial recognition, and musical pitch.',
                breakdown: 'While the left brain reads the literal words of a sentence, the right brain interprets sarcasm, jokes, and emotional tone!',
                analogy: 'Like an artist seeing the entire landscape all at once rather than analyzing individual leaves on a tree.',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'Are people strictly left-brained or right-brained?',
                conceptTag: 'Myth Busted: One Unified Team!',
                mascotText: 'You might have heard internet quizzes saying you are \'left-brained\' or \'right-brained\'. That is a total myth! Brain scans prove that every normal activity—from solving math to playing soccer or drawing—uses both hemispheres working together as one unified team.',
                badgeIcon: '🤝',
                term: 'Hemispheric Teamwork (Bilateral Processing)',
                termDef: 'The continuous collaboration of both cerebral hemispheres on all complex human thoughts, emotions, and creative tasks.',
                breakdown: 'No one is strictly \'left\' or \'right\' brained—your brain is designed to merge logic and creativity into one mind!',
                analogy: 'Like two hands playing a piano together—one hand plays the melody and the other plays the chords to make great music!',
                has3DCallout: true
            }
        ]
    },
    hemi_corpus_callosum: {
        id: 'hemi_corpus_callosum',
        title: 'Corpus Callosum: 200-Million-Fiber Bridge',
        badge: 'Lesson 3 • The Super-Bridge',
        status: 'Unlocked',
        icon: '🌉',
        region3D: 'frontal',
        quizKey: 'hemi_corpus_callosum',
        cards: [
            {
                step: 'Card 1 of 3',
                prompt: 'What is the Corpus Callosum?',
                conceptTag: '200-Million-Cable Super-Bridge',
                mascotText: 'Arching between the left and right hemispheres deep inside the brain is a massive bundle of white matter called the <strong>corpus callosum</strong>. It contains more than 200 million myelinated axon cables connecting both sides of your brain in real time!',
                badgeIcon: '🌉',
                term: 'Corpus Callosum',
                termDef: 'The wide, thick nerve tract of over 200 million axon fibers that bridges the left and right cerebral hemispheres.',
                breakdown: 'The word is Latin for \'Tough Body\' (corpus = body, callosum = hard/tough). It is the largest white matter structure in the human brain!',
                analogy: 'Like a massive undersea transatlantic fiber-optic cable carrying millions of video streams between two continents every second.',
                has3DCallout: false
            },
            {
                step: 'Card 2 of 3',
                prompt: 'How fast do thoughts cross between hemispheres?',
                conceptTag: 'Instant Millisecond Sync',
                mascotText: 'Signals cross the corpus callosum in just a few milliseconds! When your right eye sees a word, the image travels to the left hemisphere for language decoding, and the corpus callosum shares the thought with the right hemisphere before you even finish blinking.',
                badgeIcon: '⚡',
                term: 'Interhemispheric Transfer',
                termDef: 'The rapid transmission of sensory, motor, and cognitive data across the corpus callosum between hemispheres.',
                breakdown: 'Because the fibers are heavily insulated with myelin, action potentials race across at up to 100 meters per second!',
                analogy: 'Like ultra-fast local network cables syncing two powerful computers so they run as a single seamless machine.',
                has3DCallout: false
            },
            {
                step: 'Card 3 of 3',
                prompt: 'What did split-brain psychology discover?',
                conceptTag: 'Nobel Prize in Medicine',
                mascotText: 'In famous Nobel-Prize winning studies by Roger Sperry, patients whose corpus callosum was severed showed that each hemisphere could process information independently. This proved how vital the bridge is for unified thought! Explore both hemispheres in 3D.',
                badgeIcon: '🏆',
                term: 'Split-Brain Research',
                termDef: 'Classic neuropsychological experiments proving that each hemisphere possesses distinct capabilities when the bridge is severed.',
                breakdown: 'Sperry won the Nobel Prize in Medicine in 1981 for demonstrating hemispheric specialization and corpus callosum integration.',
                analogy: 'Step into the 3D model, rotate 360°, inspect the cerebral hemispheres, and ace your capstone quiz challenge!',
                has3DCallout: true
            }
        ]
    }
};

// Aliases for backwards compatibility
unitData.frontal = unitData.frontal_lobe;
unitData.parietal = unitData.parietal_lobe;
unitData.occipital = unitData.occipital_lobe;
unitData.temporal = unitData.temporal_lobe;
unitData.cer = unitData.cer_balance;
unitData.cer_lobe = unitData.cer_balance;
unitData.stem = unitData.stem_medulla;
unitData.stem_lobe = unitData.stem_medulla;
unitData.parietal_s1 = unitData.parietal_lobe;
unitData.parietal_homunculus = unitData.parietal_lobe;
unitData.parietal_proprioception = unitData.parietal_lobe;
unitData.stem_pons = unitData.stem_pons_midbrain;
unitData.stem_midbrain = unitData.stem_pons_midbrain;
unitData.hemi_contralateral = unitData.hemi_crossing;
unitData.hemi_left = unitData.hemi_specialization;
unitData.hemi_right = unitData.hemi_specialization;
unitData.hemi_callosum = unitData.hemi_corpus_callosum;
unitData.hemi_sensors = unitData.hemi_crossing;

let userKeys = 13;
let userHearts = 10;
let hubQuizQuestions = [];
let currentHubQuizIndex = 0;
let hubQuizScore = 0;
let currentHubUnitKey = 'frontal_lobe';
let currentCardIndex = 0;
let currentArcadeMode = 'ninja';
let currentGameTimer = null;
let ninjaAnimId = null;
let rhythmAnimId = null;

// Open Lesson Hub Modal (with locked check & auth interception)
window.openLessonHub = function(unitKey) {
    const track = learningTracks[currentTrackKey];
    if (track && track.nodes) {
        const nodeIndex = track.nodes.findIndex(n => n.unitKey === unitKey);
        if (nodeIndex > 0) {
            const prevKey = track.nodes[nodeIndex - 1].unitKey;
            const prevProg = getUserUnitProgress(prevKey);
            if (prevProg < 100) {
                alert('🔒 This unit is locked! Please complete the previous unit and pass its quiz to unlock this lesson.');
                return;
            }
        }
    }

    // Auth gate for saving progress
    if (!isLoggedIn && !guestBypass) {
        window.pendingLessonUnit = unitKey;
        const saveModal = document.getElementById('save-progress-modal');
        if (saveModal) saveModal.classList.add('show');
        return;
    }

    launchHubDirectly(unitKey);
};

window.launchHubDirectly = function(unitKey) {
    if (!unitData[unitKey]) return;
    currentHubUnitKey = unitKey;
    currentCardIndex = 0;

    const data = unitData[unitKey];
    const modal = document.getElementById('lesson-hub-modal');
    if (!modal) return;

    const prog = getUserUnitProgress(unitKey);
    let statusLabel = 'Start Here (0%)';
    if (prog >= 100) statusLabel = 'Mastered (100%)';
    else if (prog >= 50) statusLabel = 'In Progress (50%)';

    // Set Header
    document.getElementById('hub-unit-icon').innerText = data.icon || '🧠';
    document.getElementById('hub-unit-badge').innerText = data.badge || 'Unit';
    document.getElementById('hub-unit-status').innerText = `• ${statusLabel}`;
    document.getElementById('hub-unit-title').innerText = data.title || 'Lesson Unit';

    // Sync 3D Lab tab content
    const hub3dTitle = document.getElementById('hub-3d-title');
    const hub3dDesc = document.getElementById('hub-3d-desc');
    if (hub3dTitle) hub3dTitle.innerText = `${data.title} // 3D Lab`;
    if (hub3dDesc) hub3dDesc.innerText = `Explore the 3D neural structures of ${data.title}. Click into the interactive model to rotate 360°, inspect sulci and gyri, and explore interactive anatomical hotspots.`;

    // Reset to Cards Tab
    window.switchHubTab('cards');

    // Render Lesson Cards (Image 2 style)
    renderLessonCards();

    // Show Modal
    modal.classList.add('show');
};

window.closeSaveProgressModal = function() {
    const modal = document.getElementById('save-progress-modal');
    if (modal) modal.classList.remove('show');
    window.pendingLessonUnit = null;
};

window.handleSaveProgressAuth = function(action) {
    const saveModal = document.getElementById('save-progress-modal');
    if (saveModal) saveModal.classList.remove('show');

    if (action === 'guest') {
        guestBypass = true;
        if (window.pendingLessonUnit) {
            const unit = window.pendingLessonUnit;
            window.pendingLessonUnit = null;
            launchHubDirectly(unit);
        }
    } else if (action === 'login') {
        const authModal = document.getElementById('auth-modal');
        if (authModal) {
            authModal.classList.add('show');
            if (typeof showLogin === 'function') showLogin();
        }
    }
};

// Switch Tabs inside Lesson Hub (Cards, 3D Lab, Quiz - NO GAME)
window.switchHubTab = function(tabName) {
    document.querySelectorAll('.hub-tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-tab') === tabName);
    });

    document.querySelectorAll('.hub-tab-content').forEach(tab => {
        tab.classList.remove('active');
    });

    const targetTab = document.getElementById(`hub-tab-${tabName}`);
    if (targetTab) targetTab.classList.add('active');

    // If switching to quiz tab, automatically load and render the 3-question quiz challenge (Image 3)
    if (tabName === 'quiz') {
        startHubQuiz(currentHubUnitKey);
    }
};

// Render Lesson Cards (Matching Image 2: Gizmo Top Bar, Prompt Card, Mascot, Callout, Bottom Action Pill)
function renderLessonCards() {
    const data = unitData[currentHubUnitKey];
    if (!data || !data.cards || data.cards.length === 0) return;

    const totalCards = data.cards.length;
    if (currentCardIndex >= totalCards) currentCardIndex = totalCards - 1;
    if (currentCardIndex < 0) currentCardIndex = 0;

    const card = data.cards[currentCardIndex];

    // 1. Top Status Bar Elements
    const keysCount = document.getElementById('gizmo-keys-count');
    const heartsCount = document.getElementById('gizmo-hearts-count');
    const progressFill = document.getElementById('gizmo-progress-fill');
    const xpBadge = document.getElementById('gizmo-xp-badge');

    if (keysCount) keysCount.innerText = userKeys || 13;
    if (heartsCount) heartsCount.innerText = (userHearts !== undefined) ? userHearts : 10;
    if (xpBadge) xpBadge.innerText = `+ ${currentXP || 0} XP`;

    const progressPct = Math.round(((currentCardIndex + 1) / totalCards) * 100);
    if (progressFill) progressFill.style.width = `${progressPct}%`;

    // 2. Card Counter
    const cardNumText = document.getElementById('gizmo-card-num-text');
    if (cardNumText) cardNumText.innerText = `Card ${currentCardIndex + 1} / ${totalCards}`;

    // 3. Prompt Card with Green Chip
    const promptQ = document.getElementById('gizmo-prompt-question');
    const conceptChip = document.getElementById('gizmo-concept-chip');
    if (promptQ) promptQ.innerText = card.prompt || card.title || 'What is the main superpower of this brain region?';
    if (conceptChip) conceptChip.innerText = card.conceptTag || card.highlightTitle || 'Core Function';

    // 4. Mascot Conversational Explanation
    const convText = document.getElementById('gizmo-conversational-text');
    if (convText) convText.innerHTML = card.mascotText || card.body;

    // 5. Concept Callout Box
    const calloutBadge = document.getElementById('gizmo-callout-badge');
    const calloutTerm = document.getElementById('gizmo-callout-term');
    const calloutDef = document.getElementById('gizmo-callout-def');
    if (calloutBadge) calloutBadge.innerText = card.badgeIcon || data.icon || '🧠';
    if (calloutTerm) calloutTerm.innerText = card.term || card.title;
    if (calloutDef) calloutDef.innerText = card.termDef || card.highlightText || card.body;

    // 6. Word Breakdown and Everyday Analogy
    const breakdownEl = document.getElementById('gizmo-breakdown-text');
    const analogyEl = document.getElementById('gizmo-analogy-text');
    if (breakdownEl) breakdownEl.innerHTML = card.breakdown ? card.breakdown : '';
    if (analogyEl) analogyEl.innerHTML = card.analogy ? card.analogy : '';

    // 7. Nav Buttons
    const prevBtn = document.getElementById('btn-card-prev');
    if (prevBtn) prevBtn.disabled = (currentCardIndex === 0);

    const actionLabel = document.getElementById('gizmo-action-label');
    const actionBtn = document.getElementById('btn-gizmo-action');
    if (actionLabel && actionBtn) {
        if (currentCardIndex === totalCards - 1) {
            actionLabel.innerText = 'Next: 3D Brain Lab 🔬';
            actionBtn.onclick = () => window.switchHubTab('model3d');
        } else {
            actionLabel.innerText = 'Ok, I understand';
            actionBtn.onclick = window.advanceGizmoCard;
        }
    }
}

window.advanceGizmoCard = function() {
    const data = unitData[currentHubUnitKey];
    if (data && data.cards) {
        if (currentCardIndex < data.cards.length - 1) {
            currentCardIndex++;
            renderLessonCards();
            if (typeof playSynthesizedSound === 'function') playSynthesizedSound('click');
        } else {
            window.switchHubTab('model3d');
        }
    }
};

window.nextLessonCard = function() {
    window.advanceGizmoCard();
};

window.prevLessonCard = function() {
    if (currentCardIndex > 0) {
        currentCardIndex--;
        renderLessonCards();
        if (typeof playSynthesizedSound === 'function') playSynthesizedSound('click');
    }
};

// --- HUB QUIZ CHALLENGE (MATCHING IMAGE 3 EXACTLY) ---
function startHubQuiz(unitKey) {
    const data = unitData[unitKey];
    let bank = (quizBank[unitKey] && quizBank[unitKey].questions) ? quizBank[unitKey].questions : (quizBank[unitKey] || quizBank.frontal_lobe.questions);
    
    if (bank && bank.medium) bank = bank.medium;
    else if (bank && !Array.isArray(bank) && bank.questions) bank = bank.questions;

    if (!Array.isArray(bank)) {
        bank = [
            {
                q: "What is the main role of this brain structure?",
                options: ["Vital Autonomic Regulation", "Visual Light Processing", "Touch & Spatial Coordinate Mapping", "Executive Strategy & Reasoning"],
                answer: 0,
                explanation: "Each part of your brain has specialized superpowers working together as one team!"
            }
        ];
    }

    hubQuizQuestions = [...bank].slice(0, 3);
    currentHubQuizIndex = 0;
    hubQuizScore = 0;

    const activeView = document.getElementById('hub-quiz-active-view');
    const resultsView = document.getElementById('hub-quiz-results-view');
    if (activeView) activeView.style.display = 'block';
    if (resultsView) resultsView.style.display = 'none';

    renderHubQuizQuestion();
}

function renderHubQuizQuestion() {
    if (!hubQuizQuestions || hubQuizQuestions.length === 0) return;
    const q = hubQuizQuestions[currentHubQuizIndex];

    // Status bar updates
    const keysEl = document.getElementById('quiz-keys-count');
    const heartsEl = document.getElementById('quiz-hearts-count');
    const fillEl = document.getElementById('quiz-progress-fill');
    const xpBadge = document.getElementById('quiz-xp-badge');

    if (keysEl) keysEl.innerText = userKeys || 13;
    if (heartsEl) heartsEl.innerText = (userHearts !== undefined) ? userHearts : 10;
    if (fillEl) {
        const pct = Math.round(((currentHubQuizIndex) / hubQuizQuestions.length) * 100);
        fillEl.style.width = `${pct}%`;
    }
    if (xpBadge) xpBadge.innerText = `+ ${currentXP || 0} XP`;

    // Question card updates (Image 3)
    const qTag = document.getElementById('hub-quiz-q-tag');
    const qTitle = document.getElementById('hub-quiz-q-title');
    if (qTag) qTag.innerText = `❔ Question ${currentHubQuizIndex + 1} / ${hubQuizQuestions.length}`;
    if (qTitle) qTitle.innerText = q.q;

    // 4 pill options stack (Image 3)
    const stack = document.getElementById('hub-quiz-options-stack');
    if (stack) {
        stack.innerHTML = q.options.map((opt, idx) => `
            <button class="gizmo-quiz-pill-choice" onclick="selectHubQuizChoice(${idx})">
                ${opt}
            </button>
        `).join('');
    }

    // Hide feedback box initially
    const feedbackBox = document.getElementById('hub-quiz-feedback');
    if (feedbackBox) feedbackBox.style.display = 'none';
}

window.selectHubQuizChoice = function(choiceIndex) {
    const q = hubQuizQuestions[currentHubQuizIndex];
    if (!q) return;

    const buttons = document.querySelectorAll('.gizmo-quiz-pill-choice');
    buttons.forEach((btn, idx) => {
        btn.disabled = true;
        if (idx === q.answer) {
            btn.classList.add('correct');
        } else if (idx === choiceIndex) {
            btn.classList.add('incorrect');
        }
    });

    const isCorrect = (choiceIndex === q.answer);
    const feedbackBox = document.getElementById('hub-quiz-feedback');
    const feedbackBadge = document.getElementById('hub-quiz-feedback-badge');
    const feedbackText = document.getElementById('hub-quiz-feedback-text');
    const nextBtn = document.getElementById('btn-hub-quiz-next');

    if (isCorrect) {
        hubQuizScore++;
        if (typeof addXP === 'function') addXP(35, 'Quiz Correct Answer');
        if (typeof playSynthesizedSound === 'function') playSynthesizedSound('combo');
        if (feedbackBox) {
            feedbackBox.className = 'gizmo-quiz-feedback-box';
            feedbackBox.style.display = 'block';
        }
        if (feedbackBadge) feedbackBadge.innerText = '✔ Correct!';
    } else {
        if (userHearts > 0) userHearts--;
        const heartsEl = document.getElementById('quiz-hearts-count');
        if (heartsEl) heartsEl.innerText = userHearts;
        if (typeof playSynthesizedSound === 'function') playSynthesizedSound('spark');
        if (feedbackBox) {
            feedbackBox.className = 'gizmo-quiz-feedback-box incorrect';
            feedbackBox.style.display = 'block';
        }
        if (feedbackBadge) feedbackBadge.innerText = '✖ Not quite!';
    }

    if (feedbackText) feedbackText.innerText = q.explanation;
    if (nextBtn) {
        if (currentHubQuizIndex === hubQuizQuestions.length - 1) {
            nextBtn.innerText = 'Finish Quiz & View Results 🎉';
        } else {
            nextBtn.innerText = 'Next Question →';
        }
    }
};

window.nextQuizQuestion = function() {
    if (currentHubQuizIndex < hubQuizQuestions.length - 1) {
        currentHubQuizIndex++;
        renderHubQuizQuestion();
        if (typeof playSynthesizedSound === 'function') playSynthesizedSound('click');
    } else {
        // Complete Quiz View
        const activeView = document.getElementById('hub-quiz-active-view');
        const resultsView = document.getElementById('hub-quiz-results-view');
        if (activeView) activeView.style.display = 'none';
        if (resultsView) resultsView.style.display = 'block';

        const fillEl = document.getElementById('quiz-progress-fill');
        if (fillEl) fillEl.style.width = '100%';

        const summary = document.getElementById('hub-quiz-results-summary');
        if (summary) {
            summary.innerText = `You scored ${hubQuizScore}/${hubQuizQuestions.length}! You've mastered this lesson!`;
        }

        const earnedXP = document.getElementById('hub-quiz-earned-xp');
        if (earnedXP) earnedXP.innerText = `+100 XP`;

        // Mark 100% complete
        setUserUnitProgress(currentHubUnitKey, 100);
        userKeys++;
        if (typeof addXP === 'function') addXP(100, 'Lesson Quiz Mastered');
        if (userStreak === 0) {
            userStreak = 1;
            saveUserStreak();
        }

        if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
        if (typeof renderTrackNodes === 'function' && learningTracks[currentTrackKey]) {
            renderTrackNodes(learningTracks[currentTrackKey]);
        }

        if (typeof playSynthesizedSound === 'function') playSynthesizedSound('levelUp');
    }
};

window.completeUnitFromHub = function() {
    const modal = document.getElementById('lesson-hub-modal');
    if (modal) modal.classList.remove('show');

    if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
    if (typeof renderTrackNodes === 'function' && learningTracks[currentTrackKey]) {
        renderTrackNodes(learningTracks[currentTrackKey]);
    }
};

window.retryHubQuiz = function() {
    startHubQuiz(currentHubUnitKey);
};

// Scroll to the active in-progress node on the roadmap
window.scrollToCurrentStep = function() {
    const activeStep = document.querySelector('.path-step-row.active-step') || document.querySelector('.path-step-row:nth-child(2)');
    if (activeStep) {
        activeStep.scrollIntoView({ behavior: 'smooth', block: 'center' });
        activeStep.style.transform = 'scale(1.03)';
        setTimeout(() => activeStep.style.transform = '', 600);
    }
};

// Launch Quiz from Hub (direct trigger)
window.launchQuizFromHub = function() {
    window.switchHubTab('quiz');
};

let activeLesson3DUnit = null;

// Launch Interactive 3D Model exploration from a lesson (Always starts in full reset view)
window.launch3DFromLesson = function() {
    activeLesson3DUnit = currentHubUnitKey;
    const data = unitData[currentHubUnitKey];

    // Close the lesson hub modal
    const hubModal = document.getElementById('lesson-hub-modal');
    if (hubModal) hubModal.classList.remove('show');
    stopAllArcadeGames();

    // Show the mission banner in 3D app
    const missionBar = document.getElementById('lesson-3d-mission-bar');
    const missionTitle = document.getElementById('lesson-3d-mission-title');
    if (missionBar) missionBar.style.display = 'flex';
    if (missionTitle && data) {
        missionTitle.innerText = `${data.title} // 3D Lab`;
    }

    // Update the return button in 3D header to say "Back to Lesson"
    const backBtn = document.getElementById('btn-back-to-path');
    if (backBtn) {
        backBtn.innerHTML = `&larr; Back to Lesson`;
        backBtn.title = `Return to ${data ? data.title : 'Lesson'}`;
    }

    // Launch 3D app in full reset view
    window.open3DApp(null);
};

// Return cleanly to lessons from 3D without forcing quiz
window.returnToLessonsFrom3D = function() {
    const returnUnit = activeLesson3DUnit;
    activeLesson3DUnit = null;

    // Hide mission bar
    const missionBar = document.getElementById('lesson-3d-mission-bar');
    if (missionBar) missionBar.style.display = 'none';

    // Reset header back button text
    const backBtn = document.getElementById('btn-back-to-path');
    if (backBtn) {
        backBtn.innerHTML = `📚 Back to Lessons`;
        backBtn.title = `Return to Learning Path`;
    }

    // Return to the learning path
    window.openLearningPath();

    // If user came from a specific lesson unit, reopen that lesson hub directly!
    if (returnUnit) {
        setTimeout(() => {
            if (typeof launchHubDirectly === 'function') {
                launchHubDirectly(returnUnit);
            }
        }, 450);
    }
};

// Complete 3D exploration activity and return to lesson
window.complete3DLessonExploration = function() {
    // Award +50 XP
    if (typeof addXP === 'function') {
        addXP(50, 'Completed 3D Brain Exploration');
    }

    // Bump unit progress to at least 50%
    if (activeLesson3DUnit) {
        const currentProg = getUserUnitProgress(activeLesson3DUnit);
        if (currentProg < 50) {
            setUserUnitProgress(activeLesson3DUnit, 50);
        }
    }

    // Bump streak to at least 1 day
    if (userStreak === 0) {
        userStreak = 1;
        saveUserStreak();
    }

    if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
    if (typeof renderTrackNodes === 'function' && learningTracks[currentTrackKey]) {
        renderTrackNodes(learningTracks[currentTrackKey]);
    }

    // Play synthesized celebratory sound
    playSynthesizedSound('combo');

    const returnUnit = activeLesson3DUnit;
    activeLesson3DUnit = null;

    // Hide mission bar
    const missionBar = document.getElementById('lesson-3d-mission-bar');
    if (missionBar) missionBar.style.display = 'none';

    // Reset header back button text
    const backBtn = document.getElementById('btn-back-to-path');
    if (backBtn) {
        backBtn.innerHTML = `📚 Back to Lessons`;
        backBtn.title = `Return to Learning Path`;
    }

    // Return to the learning path
    window.openLearningPath();

    // Reopen the lesson hub with celebratory switch to quiz
    if (returnUnit) {
        setTimeout(() => {
            if (typeof launchHubDirectly === 'function') {
                launchHubDirectly(returnUnit);
                window.switchHubTab('quiz');
            }
        }, 450);
    }
};

// Initialize Learning Path on startup
document.addEventListener('DOMContentLoaded', () => {
    // Initialize stats and render initial The Four Lobes track (Section 1)
    if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
    window.switchLearningTrack('lobes');

    const closeBtn = document.getElementById('close-lesson-hub-modal');
    const hubModal = document.getElementById('lesson-hub-modal');
    if (closeBtn && hubModal) {
        closeBtn.addEventListener('click', () => {
            hubModal.classList.remove('show');
            stopAllArcadeGames();
        });
    }

    const jump3DBtn = document.getElementById('btn-hub-jump-3d');
    if (jump3DBtn && hubModal) {
        jump3DBtn.addEventListener('click', () => {
            window.launch3DFromLesson();
        });
    }
});

// =========================================================================
// --- ULTRA-FUN ARCADE GAME 1: SENSORY SPARK NINJA (CANVAS SLICER) ---
// =========================================================================

function initNinjaArcadeGame(container) {
    container.innerHTML = `
        <div class="game-header-bar">
            <span class="game-title-text">🗡️ Sensory Spark Ninja // Fruit-Slice Action</span>
            <div style="display: flex; gap: 10px; align-items: center;">
                <span id="ninja-timer-display" class="game-score-pill">Time: 30s</span>
                <span id="ninja-score-display" class="game-score-pill" style="color: #facc15; border-color: #facc15;">Score: 0</span>
            </div>
        </div>
        <div class="ninja-canvas-wrapper">
            <canvas id="ninja-canvas" width="680" height="320"></canvas>
            <div id="ninja-combo-banner" class="ninja-combo-banner">3x COMBO!</div>
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 14px;">
            <p style="color: #94a3b8; font-size: 0.88rem; margin: 0;">
                🖱️ <strong>Click & Drag (or Swipe)</strong> to slice glowing sensory signals! Avoid black-hole Static Glitches!
            </p>
            <button id="btn-start-ninja" class="game-start-btn" style="padding: 10px 24px; font-size: 0.95rem;" onclick="startNinjaGame()">Start Slicing ⚔️</button>
        </div>
    `;

    setupNinjaCanvas();
}

let ninjaState = {
    running: false,
    score: 0,
    timeLeft: 30,
    combo: 0,
    orbs: [],
    particles: [],
    trail: []
};

function setupNinjaCanvas() {
    const canvas = document.getElementById('ninja-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    // Make crisp on High DPI displays
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * (window.devicePixelRatio || 1);
    canvas.height = 320 * (window.devicePixelRatio || 1);
    ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);

    let isDown = false;

    const handlePointerDown = (e) => {
        isDown = true;
        const pt = getCanvasPoint(e, canvas);
        ninjaState.trail = [pt];
    };

    const handlePointerMove = (e) => {
        if (!isDown && e.type.includes('touch')) isDown = true;
        if (!isDown) return;

        const pt = getCanvasPoint(e, canvas);
        ninjaState.trail.push(pt);
        if (ninjaState.trail.length > 10) ninjaState.trail.shift();

        // Check slices against active orbs
        checkNinjaSlices(pt);
    };

    const handlePointerUp = () => {
        isDown = false;
        ninjaState.trail = [];
    };

    canvas.onmousedown = handlePointerDown;
    window.onmousemove = handlePointerMove;
    window.onmouseup = handlePointerUp;

    canvas.ontouchstart = handlePointerDown;
    canvas.ontouchmove = handlePointerMove;
    canvas.ontouchend = handlePointerUp;

    // Draw initial idle screen
    drawNinjaFrame(ctx, canvas.width / (window.devicePixelRatio || 1), 320);
}

function getCanvasPoint(e, canvas) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
        x: clientX - rect.left,
        y: clientY - rect.top
    };
}

window.startNinjaGame = function() {
    const btn = document.getElementById('btn-start-ninja');
    if (btn) btn.style.display = 'none';

    ninjaState.running = true;
    ninjaState.score = 0;
    ninjaState.timeLeft = 30;
    ninjaState.combo = 0;
    ninjaState.orbs = [];
    ninjaState.particles = [];
    ninjaState.trail = [];

    // Countdown Timer
    currentGameTimer = setInterval(() => {
        ninjaState.timeLeft--;
        const timerEl = document.getElementById('ninja-timer-display');
        if (timerEl) timerEl.innerText = `Time: ${ninjaState.timeLeft}s`;

        if (ninjaState.timeLeft <= 0) {
            stopAllArcadeGames();
            ninjaState.running = false;
            showGameVictory(`Sensory Spark Ninja High Score: ${ninjaState.score} Points!`, 50);
        }
    }, 1000);

    // Orb Spawner Loop
    spawnNinjaOrbs();

    // 60FPS Game Loop
    loopNinjaCanvas();
};

function spawnNinjaOrbs() {
    if (!ninjaState.running) return;

    const canvas = document.getElementById('ninja-canvas');
    const width = canvas ? (canvas.width / (window.devicePixelRatio || 1)) : 640;

    const orbTypes = [
        { name: 'Touch', color: '#a855f7', pts: 100, label: '🤚 Touch' },
        { name: 'Vibration', color: '#38bdf8', pts: 150, label: '〰️ Vib' },
        { name: 'Heat', color: '#f59e0b', pts: 100, label: '🔥 Heat' },
        { name: 'Proprio', color: '#10b981', pts: 200, label: '🧭 GPS' },
        { name: 'Glitch', color: '#ef4444', pts: -150, label: '☠️ Glitch', isBad: true }
    ];

    const pick = orbTypes[Math.floor(Math.random() * orbTypes.length)];
    const startX = 60 + Math.random() * (width - 120);

    ninjaState.orbs.push({
        x: startX,
        y: 330,
        vx: (Math.random() - 0.5) * 3,
        vy: -7.5 - Math.random() * 3.5,
        radius: 26,
        type: pick,
        sliced: false,
        halfOffset: 0
    });

    if (ninjaState.running) {
        setTimeout(spawnNinjaOrbs, 600 + Math.random() * 600);
    }
}

function checkNinjaSlices(pt) {
    if (!ninjaState.running) return;

    ninjaState.orbs.forEach(orb => {
        if (!orb.sliced) {
            const dx = pt.x - orb.x;
            const dy = pt.y - orb.y;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist < orb.radius + 15) {
                orb.sliced = true;

                if (orb.type.isBad) {
                    playSynthesizedSound('glitch');
                    ninjaState.score = Math.max(0, ninjaState.score + orb.type.pts);
                    ninjaState.combo = 0;
                } else {
                    ninjaState.combo++;
                    playSynthesizedSound(ninjaState.combo >= 3 ? 'combo' : 'slice');

                    const bonus = ninjaState.combo >= 3 ? orb.type.pts * 2 : orb.type.pts;
                    ninjaState.score += bonus;

                    if (ninjaState.combo >= 3) {
                        showNinjaComboBanner(`${ninjaState.combo}x NEURAL COMBO!`);
                    }
                }

                const scoreEl = document.getElementById('ninja-score-display');
                if (scoreEl) scoreEl.innerText = `Score: ${ninjaState.score}`;

                // Spawn Spark Particles
                for (let i = 0; i < 16; i++) {
                    const angle = Math.random() * Math.PI * 2;
                    const speed = 2 + Math.random() * 5;
                    ninjaState.particles.push({
                        x: orb.x,
                        y: orb.y,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        color: orb.type.color,
                        radius: 2 + Math.random() * 3,
                        alpha: 1
                    });
                }
            }
        }
    });
}

function showNinjaComboBanner(text) {
    const banner = document.getElementById('ninja-combo-banner');
    if (!banner) return;
    banner.innerText = text;
    banner.style.opacity = '1';
    banner.style.transform = 'translate(-50%, -50%) scale(1.15)';
    setTimeout(() => {
        if (banner) {
            banner.style.opacity = '0';
            banner.style.transform = 'translate(-50%, -50%) scale(0.9)';
        }
    }, 500);
}

function loopNinjaCanvas() {
    if (!ninjaState.running) return;

    const canvas = document.getElementById('ninja-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.width / (window.devicePixelRatio || 1);
    const height = 320;

    // Physics Update
    ninjaState.orbs.forEach(orb => {
        orb.x += orb.vx;
        orb.y += orb.vy;
        orb.vy += 0.18; // Gravity
        if (orb.sliced) orb.halfOffset += 2;
    });

    // Remove off-screen orbs
    ninjaState.orbs = ninjaState.orbs.filter(o => o.y < 380);

    // Update Particles
    ninjaState.particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.1;
        p.alpha -= 0.025;
    });
    ninjaState.particles = ninjaState.particles.filter(p => p.alpha > 0);

    drawNinjaFrame(ctx, width, height);

    ninjaAnimId = requestAnimationFrame(loopNinjaCanvas);
}

function drawNinjaFrame(ctx, width, height) {
    ctx.clearRect(0, 0, width, height);

    // Draw Orbs
    ninjaState.orbs.forEach(orb => {
        ctx.save();
        if (!orb.sliced) {
            ctx.shadowColor = orb.type.color;
            ctx.shadowBlur = 18;
            ctx.fillStyle = orb.type.color;
            ctx.beginPath();
            ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
            ctx.fill();

            // Label inside orb
            ctx.shadowBlur = 0;
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 11px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(orb.type.label, orb.x, orb.y);
        } else {
            // Sliced halves falling apart
            ctx.fillStyle = orb.type.color;
            ctx.beginPath();
            ctx.arc(orb.x - orb.halfOffset, orb.y, orb.radius, 0, Math.PI);
            ctx.fill();

            ctx.beginPath();
            ctx.arc(orb.x + orb.halfOffset, orb.y, orb.radius, Math.PI, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    });

    // Draw Particles
    ninjaState.particles.forEach(p => {
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    });

    // Draw Glowing Blade Trail
    if (ninjaState.trail.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.shadowColor = '#6366f1';
        ctx.shadowBlur = 16;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(ninjaState.trail[0].x, ninjaState.trail[0].y);
        for (let i = 1; i < ninjaState.trail.length; i++) {
            ctx.lineTo(ninjaState.trail[i].x, ninjaState.trail[i].y);
        }
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
    }
}

// =========================================================================
// --- ULTRA-FUN ARCADE GAME 2: AUTONOMIC PULSE RHYTHM HERO ---
// =========================================================================

function initRhythmArcadeGame(container) {
    container.innerHTML = `
        <div class="game-header-bar">
            <span class="game-title-text">⚡ Autonomic Pulse Rhythm Hero</span>
            <div style="display: flex; gap: 10px; align-items: center;">
                <span id="rhythm-multiplier-pill" class="game-score-pill" style="color: #10b981; border-color: #10b981;">1x Mult</span>
                <span id="rhythm-score-display" class="game-score-pill">Score: 0</span>
            </div>
        </div>
        <div class="rhythm-stage">
            <div class="rhythm-lane" id="lane-0"><span class="rhythm-lane-label">🫀 Cardio (A)</span></div>
            <div class="rhythm-lane" id="lane-1"><span class="rhythm-lane-label">🫁 Resp (S)</span></div>
            <div class="rhythm-lane" id="lane-2"><span class="rhythm-lane-label">⚡ Reflex (D)</span></div>
            <div class="rhythm-hit-zone"></div>
            <div id="rhythm-feedback" class="rhythm-feedback-text">PERFECT!</div>
            <div class="rhythm-btn-bar">
                <button class="rhythm-key-btn" id="rhythm-btn-0" onclick="triggerRhythmKey(0)">A</button>
                <button class="rhythm-key-btn" id="rhythm-btn-1" onclick="triggerRhythmKey(1)">S</button>
                <button class="rhythm-key-btn" id="rhythm-btn-2" onclick="triggerRhythmKey(2)">D</button>
            </div>
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 14px;">
            <p style="color: #94a3b8; font-size: 0.88rem; margin: 0;">
                🎹 Press <strong>A, S, D</strong> (or tap buttons) as vital pulses cross the cyan strike bar!
            </p>
            <button id="btn-start-rhythm" class="game-start-btn" style="padding: 10px 24px; font-size: 0.95rem;" onclick="startRhythmGame()">Start Beat 🎵</button>
        </div>
    `;

    // Keyboard bindings for rhythm
    window.onkeydown = (e) => {
        if (currentArcadeMode !== 'rhythm' || !rhythmState.running) return;
        if (e.key === 'a' || e.key === 'A') triggerRhythmKey(0);
        else if (e.key === 's' || e.key === 'S') triggerRhythmKey(1);
        else if (e.key === 'd' || e.key === 'D') triggerRhythmKey(2);
    };
}

let rhythmState = {
    running: false,
    score: 0,
    multiplier: 1,
    combo: 0,
    notes: [],
    spawnCount: 0
};

window.startRhythmGame = function() {
    const btn = document.getElementById('btn-start-rhythm');
    if (btn) btn.style.display = 'none';

    rhythmState.running = true;
    rhythmState.score = 0;
    rhythmState.multiplier = 1;
    rhythmState.combo = 0;
    rhythmState.notes = [];
    rhythmState.spawnCount = 0;

    spawnRhythmBeat();
    loopRhythmHero();
};

function spawnRhythmBeat() {
    if (!rhythmState.running) return;

    if (rhythmState.spawnCount >= 25) {
        // Round Complete!
        stopAllArcadeGames();
        rhythmState.running = false;
        showGameVictory(`Autonomic Rhythm Hero High Score: ${rhythmState.score} Points!`, 50);
        return;
    }

    rhythmState.spawnCount++;
    const lane = Math.floor(Math.random() * 3);
    const icons = ['🫀', '🫁', '⚡'];
    const colors = ['#f43f5e', '#38bdf8', '#fbbf24'];

    const laneEl = document.getElementById(`lane-${lane}`);
    if (laneEl) {
        const noteEl = document.createElement('div');
        noteEl.className = 'rhythm-pulse-note';
        noteEl.innerText = icons[lane];
        noteEl.style.color = colors[lane];
        noteEl.style.top = '0px';
        laneEl.appendChild(noteEl);

        rhythmState.notes.push({
            el: noteEl,
            lane: lane,
            y: 0,
            hit: false
        });
    }

    // Play rhythmic background beat click
    playSynthesizedSound('rhythm_hit');

    if (rhythmState.running) {
        setTimeout(spawnRhythmBeat, 800 + Math.random() * 400);
    }
}

function loopRhythmHero() {
    if (!rhythmState.running) return;

    const hitZoneY = 264; // bottom 56px in a 320px stage

    for (let i = rhythmState.notes.length - 1; i >= 0; i--) {
        const note = rhythmState.notes[i];
        note.y += 3.8;
        note.el.style.top = `${note.y}px`;

        // If missed and fallen off bottom
        if (note.y > hitZoneY + 35 && !note.hit) {
            note.hit = true;
            note.el.remove();
            rhythmState.notes.splice(i, 1);
            showRhythmFeedback('MISS', 'feedback-miss');
            rhythmState.combo = 0;
            rhythmState.multiplier = 1;
            updateRhythmMultiplier();
        }
    }

    rhythmAnimId = requestAnimationFrame(loopRhythmHero);
}

window.triggerRhythmKey = function(laneIndex) {
    if (!rhythmState.running) return;

    // Visual button bounce
    const btn = document.getElementById(`rhythm-btn-${laneIndex}`);
    if (btn) {
        btn.classList.add('pressed');
        setTimeout(() => btn.classList.remove('pressed'), 120);
    }

    const hitZoneY = 264;
    let found = false;

    for (let i = 0; i < rhythmState.notes.length; i++) {
        const note = rhythmState.notes[i];
        if (note.lane === laneIndex && !note.hit) {
            const diff = Math.abs(note.y - hitZoneY);

            if (diff < 24) {
                // Perfect!
                note.hit = true;
                playSynthesizedSound('slice');
                rhythmState.combo++;
                rhythmState.score += 100 * rhythmState.multiplier;
                showRhythmFeedback('PERFECT! +100', 'feedback-perfect');
                removeRhythmNote(note, i);
                checkRhythmCombo();
                found = true;
                break;
            } else if (diff < 46) {
                // Great!
                note.hit = true;
                playSynthesizedSound('slice');
                rhythmState.combo++;
                rhythmState.score += 50 * rhythmState.multiplier;
                showRhythmFeedback('GREAT! +50', 'feedback-great');
                removeRhythmNote(note, i);
                checkRhythmCombo();
                found = true;
                break;
            }
        }
    }

    if (!found) {
        showRhythmFeedback('MISS', 'feedback-miss');
        rhythmState.combo = 0;
        rhythmState.multiplier = 1;
        updateRhythmMultiplier();
    }

    const scoreDisplay = document.getElementById('rhythm-score-display');
    if (scoreDisplay) scoreDisplay.innerText = `Score: ${rhythmState.score}`;
};

function removeRhythmNote(note, index) {
    if (note.el) note.el.remove();
    rhythmState.notes.splice(index, 1);
}

function checkRhythmCombo() {
    if (rhythmState.combo >= 8) rhythmState.multiplier = 4;
    else if (rhythmState.combo >= 5) rhythmState.multiplier = 3;
    else if (rhythmState.combo >= 2) rhythmState.multiplier = 2;
    updateRhythmMultiplier();
}

function updateRhythmMultiplier() {
    const multPill = document.getElementById('rhythm-multiplier-pill');
    if (multPill) {
        multPill.innerText = `${rhythmState.multiplier}x Multiplier`;
        multPill.style.color = rhythmState.multiplier >= 3 ? '#facc15' : '#10b981';
        multPill.style.borderColor = rhythmState.multiplier >= 3 ? '#facc15' : '#10b981';
    }
}

function showRhythmFeedback(text, cls) {
    const feedback = document.getElementById('rhythm-feedback');
    if (!feedback) return;
    feedback.innerText = text;
    feedback.className = `rhythm-feedback-text ${cls}`;
    feedback.style.opacity = '1';
    feedback.style.transform = 'translate(-50%, -50%) scale(1.1)';
    setTimeout(() => {
        if (feedback) {
            feedback.style.opacity = '0';
            feedback.style.transform = 'translate(-50%, -50%) scale(0.9)';
        }
    }, 350);
}

// -------------------------------------------------------------
// Unit Drill Games (Tactile & Reflex Games)
// -------------------------------------------------------------
function initUnitMiniGame(unitKey) {
    const container = document.getElementById('game-container-area');
    if (!container) return;

    stopAllArcadeGames();

    if (unitKey.includes('parietal')) {
        renderFrontalSortGame(container);
    } else {
        renderStemReflexGame(container);
    }
}

function renderStemReflexGame(container) {
    container.innerHTML = `
        <div class="game-header-bar">
            <span class="game-title-text">⚡ Survival Reflex Tap</span>
            <span id="game-score-display" class="game-score-pill">Score: 0 / 5</span>
        </div>
        <div class="game-canvas-stage">
            <h4 id="reflex-alert-text" style="color: #f43f5e; font-size: 1.25rem; margin-bottom: 8px;">EMERGENCY ALERT</h4>
            <p id="reflex-scenario" style="color: #cbd5e1; font-size: 1.05rem; margin-bottom: 20px;">
                Press START to initiate real-time autonomic reflex challenge!
            </p>
            <div id="reflex-buttons-container" class="reflex-grid" style="display: none;">
                <button class="reflex-btn" onclick="checkReflexAnswer('cardiac')">🫀 Cardio Medulla</button>
                <button class="reflex-btn" onclick="checkReflexAnswer('respiratory')">🫁 Pons Breathing Rhythm</button>
                <button class="reflex-btn" onclick="checkReflexAnswer('swallow')">👄 Cranial Swallowing</button>
                <button class="reflex-btn" onclick="checkReflexAnswer('ras')">👁️ RAS Alertness Pulse</button>
            </div>
            <button id="btn-start-stem-game" class="game-start-btn" onclick="startStemReflexGame()">Start Reflex Drill</button>
        </div>
    `;
}

let stemGameScore = 0;
let stemActiveCorrectKey = null;

window.startStemReflexGame = function() {
    stemGameScore = 0;
    document.getElementById('btn-start-stem-game').style.display = 'none';
    document.getElementById('reflex-buttons-container').style.display = 'grid';
    nextStemReflexPrompt();
};

function nextStemReflexPrompt() {
    if (stemGameScore >= 5) {
        showGameVictory("Brain Stem Autopilot Mastered!", 50);
        return;
    }

    const scenarios = [
        { text: "⚠️ Heart rate slowing down! Trigger emergency cardiac regulation!", key: "cardiac" },
        { text: "⚠️ Carbon dioxide rising in bloodstream! Accelerate breathing diaphragm!", key: "respiratory" },
        { text: "⚠️ Food particle detected in pharynx! Trigger automatic swallowing reflex!", key: "swallow" },
        { text: "⚠️ Sudden loud noise detected! Activate RAS alert system!", key: "ras" }
    ];

    const pick = scenarios[Math.floor(Math.random() * scenarios.length)];
    stemActiveCorrectKey = pick.key;

    const alertText = document.getElementById('reflex-alert-text');
    const scenarioText = document.getElementById('reflex-scenario');
    if (alertText) alertText.innerText = "🚨 AUTONOMIC STIMULUS DETECTED";
    if (scenarioText) scenarioText.innerText = pick.text;
}

window.checkReflexAnswer = function(chosenKey) {
    if (chosenKey === stemActiveCorrectKey) {
        stemGameScore++;
        document.getElementById('game-score-display').innerText = `Score: ${stemGameScore} / 5`;
        nextStemReflexPrompt();
    } else {
        const scenarioText = document.getElementById('reflex-scenario');
        if (scenarioText) {
            scenarioText.innerText = "❌ Incorrect autonomic path! Try the correct nerve center!";
            scenarioText.style.color = '#f43f5e';
            setTimeout(() => { if (scenarioText) scenarioText.style.color = '#cbd5e1'; }, 800);
        }
    }
};

function renderFrontalSortGame(container) {
    container.innerHTML = `
        <div class="game-header-bar">
            <span class="game-title-text">🎯 Executive Decision Sorter</span>
            <span id="sort-score-display" class="game-score-pill">Score: 0 / 5</span>
        </div>
        <div class="game-canvas-stage">
            <div id="sort-prompt-card" class="duel-card">
                Press START to sort incoming brain signals!
            </div>
            <div id="sort-btn-row" class="duel-btn-row" style="display: none;">
                <button class="duel-side-btn left-btn" onclick="checkSortAnswer('frontal')">🧠 Frontal (Planning / Logic)</button>
                <button class="duel-side-btn right-btn" onclick="checkSortAnswer('parietal')">🤚 Parietal (Touch / Sensory)</button>
            </div>
            <button id="btn-start-sort-game" class="game-start-btn" onclick="startFrontalSortGame()">Start Sorting</button>
        </div>
    `;
}

let sortScore = 0;
let sortActiveKey = null;

window.startFrontalSortGame = function() {
    sortScore = 0;
    document.getElementById('btn-start-sort-game').style.display = 'none';
    document.getElementById('sort-btn-row').style.display = 'flex';
    nextSortPrompt();
};

function nextSortPrompt() {
    if (sortScore >= 5) {
        showGameVictory("Executive Sorter Mastered!", 50);
        return;
    }

    const scenarios = [
        { text: "Planning a study schedule for upcoming final exams", target: "frontal" },
        { text: "Feeling the warm temperature of fresh tea on your fingertips", target: "parietal" },
        { text: "Calculating a complex algebra equation step-by-step", target: "frontal" },
        { text: "Perceiving the scratchy texture of coarse sandpaper", target: "parietal" },
        { text: "Deciding to restrain anger during an argument", target: "frontal" },
        { text: "Knowing your arm is raised in the dark without looking", target: "parietal" }
    ];

    const item = scenarios[Math.floor(Math.random() * scenarios.length)];
    sortActiveKey = item.target;

    const card = document.getElementById('sort-prompt-card');
    if (card) card.innerText = item.text;
}

window.checkSortAnswer = function(chosen) {
    if (chosen === sortActiveKey) {
        sortScore++;
        document.getElementById('sort-score-display').innerText = `Score: ${sortScore} / 5`;
        nextSortPrompt();
    } else {
        const card = document.getElementById('sort-prompt-card');
        if (card) {
            card.style.background = '#fee2e2';
            setTimeout(() => { if (card) card.style.background = 'white'; }, 400);
        }
    }
};

// Generic Game Victory Screen
function showGameVictory(gameTitle, xpAwarded) {
    const container = document.getElementById('game-container-area');
    if (!container) return;

    if (typeof addXP === 'function') {
        addXP(xpAwarded, gameTitle);
    }

    // Bump progress for the current unit to 50%
    if (currentHubUnitKey) {
        const currentProg = getUserUnitProgress(currentHubUnitKey);
        if (currentProg < 50) {
            setUserUnitProgress(currentHubUnitKey, 50);
        }
    }

    // Bump streak to at least 1 day
    if (userStreak === 0) {
        userStreak = 1;
        saveUserStreak();
    }

    if (typeof updatePathHeaderStats === 'function') updatePathHeaderStats();
    if (typeof renderTrackNodes === 'function' && learningTracks[currentTrackKey]) {
        renderTrackNodes(learningTracks[currentTrackKey]);
    }

    container.innerHTML = `
        <div style="text-align: center; padding: 36px 20px; animation: modalPopIn 0.3s ease;">
            <div style="font-size: 3.5rem; margin-bottom: 8px;">🎉</div>
            <h2 style="color: #38bdf8; font-size: 1.7rem; margin-bottom: 6px;">Activity Complete!</h2>
            <p style="color: #cbd5e1; font-size: 1.05rem; margin-bottom: 16px;">${gameTitle}</p>
            <div style="background: rgba(16, 185, 129, 0.2); border: 1px solid #10b981; color: #10b981; padding: 10px 22px; border-radius: 12px; font-weight: 800; font-size: 1.15rem; display: inline-block; margin-bottom: 24px;">
                +${xpAwarded} XP Awarded!
            </div>
            <div style="display: flex; justify-content: center; gap: 14px;">
                <button class="lp-btn-primary" style="padding: 12px 24px;" onclick="window.switchHubTab('quiz')">Take Unit Quiz 🚀</button>
                <button class="lp-btn-secondary" style="padding: 12px 24px; color: white; border-color: rgba(255,255,255,0.3);" onclick="selectArcadeMode(currentArcadeMode)">Play Again 🔄</button>
            </div>
        </div>
    `;
}



