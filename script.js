// Core application logic for Air Piano: Handles MediaPipe gesture recognition, audio synthesis, and canvas rendering.
// Audio Context and Sound Generation
class AudioEngine {
    constructor() {
        this.audioContext = null;
        this.masterGain = null;
        this.isInitialized = false;

        // Piano notes (C4 to C6)
        this.pianoNotes = [
            261.63, 277.18, 293.66, 311.13, 329.63, 349.23, 369.99, 392.00, 415.30, 440.00, 466.16, 493.88, // C4-B4
            523.25, 554.37, 587.33, 622.25, 659.25, 698.46, 739.99, 783.99, 830.61, 880.00, 932.33, 987.77  // C5-B5
        ];


        this.activeNotes = new Set();
        this.smoothingFactor = 0.8;
        this.previousPositions = {};
        this.noteCooldowns = new Map(); // Prevent rapid retriggering
    }

    async initializeAudio() {
        if (this.isInitialized) return;

        try {
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();

            // Resume audio context if suspended (required by modern browsers)
            if (this.audioContext.state === 'suspended') {
                await this.audioContext.resume();
            }

            this.masterGain = this.audioContext.createGain();
            this.masterGain.connect(this.audioContext.destination);
            this.masterGain.gain.value = 0.3;

            this.isInitialized = true;
            console.log('Audio context initialized successfully');
        } catch (error) {
            console.error('Failed to initialize audio context:', error);
        }
    }

    async playNote(frequency, duration = 3.0, type = 'sine') {
        // Check cooldown to prevent flickering
        const now = Date.now();
        const lastPlayed = this.noteCooldowns.get(frequency) || 0;
        if (now - lastPlayed < 100) return; // 100ms cooldown

        try {
            const oscillator = this.audioContext.createOscillator();
            const gainNode = this.audioContext.createGain();

            oscillator.connect(gainNode);
            gainNode.connect(this.masterGain);

            oscillator.frequency.setValueAtTime(frequency, this.audioContext.currentTime);
            oscillator.type = type;

            gainNode.gain.setValueAtTime(0.1, this.audioContext.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + duration);

            oscillator.start();
            oscillator.stop(this.audioContext.currentTime + duration);

            this.activeNotes.add(frequency);
            this.noteCooldowns.set(frequency, now);

            setTimeout(() => this.activeNotes.delete(frequency), duration * 1000);
        } catch (error) {
            console.error('Error playing note:', error);
        }
    }


    smoothPosition(key, currentPos) {
        if (!this.previousPositions[key]) {
            this.previousPositions[key] = currentPos;
            return currentPos;
        }

        const smoothed = {
            x: this.previousPositions[key].x * this.smoothingFactor + currentPos.x * (1 - this.smoothingFactor),
            y: this.previousPositions[key].y * this.smoothingFactor + currentPos.y * (1 - this.smoothingFactor)
        };

        this.previousPositions[key] = smoothed;
        return smoothed;
    }
}

// Gesture Recognition
class GestureDetector {
    constructor(audioEngine) {
        this.audioEngine = audioEngine;
        this.lastPlayedNotes = new Set();
        this.pinchHistory = new Map(); // Track pinch stability
    }

    detectPianoGestures(landmarks, isLeftHand) {
        const notes = [];
        const thumb = landmarks[4]; // thumb tip
        const fingers = [8, 12, 16, 20]; // index, middle, ring, pinky tips

        if (!thumb) return notes;

        // Check for pinches between thumb and each finger
        fingers.forEach((fingerIndex, i) => {
            const finger = landmarks[fingerIndex];
            if (finger) {
                const distance = Math.sqrt(
                    Math.pow(thumb.x - finger.x, 2) + Math.pow(thumb.y - finger.y, 2)
                );

                const pinchKey = `${isLeftHand ? 'left' : 'right'}_pinch_${i}`;
                const isPinched = distance < 0.05;
                const wasPinched = this.pinchHistory.get(pinchKey) || false;

                // Update pinch history
                this.pinchHistory.set(pinchKey, isPinched);

                // Only trigger on pinch start (not continuous)
                if (isPinched && !wasPinched) {
                    let noteIndex, noteName;

                    if (isLeftHand) {
                        // Left hand: A, B, C, D
                        const naturalIndices = [9, 11, 12, 14]; // A=9, B=11, C=12, D=14
                        noteIndex = naturalIndices[i];
                        noteName = ['A', 'B', 'C', 'D'][i];
                    } else {
                        // Right hand: E, F, G, A
                        const sharpIndices = [16, 17, 19, 21]; // E=16, F=17, G=19, A=21
                        noteIndex = sharpIndices[i];
                        noteName = ['E', 'F', 'G', 'A'][i];
                    }

                    const frequency = this.audioEngine.pianoNotes[noteIndex];

                    // Play the note for 3 seconds
                    this.audioEngine.playNote(frequency, 3.0);
                    notes.push({index: noteIndex, note: noteName, position: finger, frequency: frequency, hand: isLeftHand ? 'left' : 'right'});
                }
            }
        });

        return notes;
    }

    async processGestures(results) {
        const activeNotes = [];

        if (results.multiHandLandmarks && results.multiHandedness) {
            results.multiHandLandmarks.forEach((landmarks, handIndex) => {
                const isLeftHand = results.multiHandedness[handIndex].label === 'Left';
                const pianoNotes = this.detectPianoGestures(landmarks, isLeftHand);
                activeNotes.push(...pianoNotes);
            });
        }

        return activeNotes;
    }
}

// Visual Interface
class VisualInterface {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
    }

    drawPiano(activeNotes) {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        // Draw pinch guide on the left
        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        this.ctx.fillRect(0, 0, 200, this.canvas.height);

        this.ctx.fillStyle = '#FFFFFF';
        this.ctx.font = 'bold 14px Arial';
        this.ctx.textAlign = 'left';
        this.ctx.fillText('PINCH GUIDE', 10, 30);

        this.ctx.font = '12px Arial';
        let y = 60;
        const leftInstructions = [
            'LEFT HAND:',
            'Thumb+Index=A',
            'Thumb+Middle=B',
            'Thumb+Ring=C',
            'Thumb+Pinky=D'
        ];

        const rightInstructions = [
            'RIGHT HAND:',
            'Thumb+Index=E',
            'Thumb+Middle=F',
            'Thumb+Ring=G',
            'Thumb+Pinky=A'
        ];

        leftInstructions.forEach((instruction) => {
            this.ctx.fillText(instruction, 10, y);
            y += 20;
        });

        rightInstructions.forEach((instruction) => {
            this.ctx.fillText(instruction, 10, y);
            y += 20;
        });

        // Display active notes in the center-right
        if (activeNotes.length > 0) {
            this.ctx.fillStyle = 'rgba(255, 215, 0, 0.9)';
            this.ctx.fillRect(250, this.canvas.height / 2 - 50, this.canvas.width - 250, 100);

            this.ctx.fillStyle = '#000000';
            this.ctx.font = 'bold 32px Arial';
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';

            // Group notes by hand
            const leftNotes = activeNotes.filter(note => note.hand === 'left').map(note => note.note);
            const rightNotes = activeNotes.filter(note => note.hand === 'right').map(note => note.note);

            let displayText = '';
            if (leftNotes.length > 0) displayText += `Left: ${leftNotes.join(' ')}`;
            if (rightNotes.length > 0) displayText += `${leftNotes.length > 0 ? ' | ' : ''}Right: ${rightNotes.join(' ')}`;

            this.ctx.fillText(`Playing: ${displayText}`, (250 + this.canvas.width) / 2, this.canvas.height / 2);
        }
    }

    update(activeNotes) {
        this.drawPiano(activeNotes);
    }
}

// Main Application
class AirInstrumentsApp {
    constructor() {
        this.videoElement = document.getElementById('video');
        this.canvasElement = document.getElementById('canvas');
        this.instrumentCanvas = document.getElementById('instrument-canvas');

        // Set canvas size based on screen size for mobile responsiveness
        this.screenWidth = Math.min(window.innerWidth, 1000);
        this.screenHeight = Math.min(window.innerHeight * 0.7, 750);
        this.canvasElement.width = this.screenWidth;
        this.canvasElement.height = this.screenHeight;
        this.instrumentCanvas.width = this.screenWidth;
        this.instrumentCanvas.height = this.screenHeight;
        this.canvasCtx = this.canvasElement.getContext('2d');

        this.audioEngine = new AudioEngine();
        this.gestureDetector = new GestureDetector(this.audioEngine);
        this.visualInterface = new VisualInterface(this.instrumentCanvas);
        this.audioInitialized = false;

        this.setupEventListeners();
        this.initializeMediaPipe();
        this.showAudioPrompt();
    }

    showAudioPrompt() {
        const prompt = document.createElement('div');
        prompt.id = 'audio-prompt';
        prompt.innerHTML = `
            <div style="position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
                        background: rgba(0,0,0,0.8); color: white; padding: 20px; border-radius: 10px;
                        text-align: center; z-index: 1000; font-family: Arial, sans-serif;">
                <h3>🎵 Click anywhere to enable audio</h3>
                <p>Audio needs to be enabled for the piano to work</p>
            </div>
        `;
        document.body.appendChild(prompt);
    }

    async initializeAudio() {
        if (this.audioInitialized) return;

        try {
            await this.audioEngine.initializeAudio();
            this.audioInitialized = true;

            // Remove the audio prompt
            const prompt = document.getElementById('audio-prompt');
            if (prompt) {
                prompt.remove();
            }

            console.log('Audio initialized successfully');
        } catch (error) {
            console.error('Failed to initialize audio:', error);
        }
    }

    setupEventListeners() {
        // Initialize audio on any click
        document.addEventListener('click', () => this.initializeAudio());
    }

    initializeMediaPipe() {
        const hands = new Hands({
            locateFile: (file) => {
                return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
            }
        });

        hands.setOptions({
            maxNumHands: 2,
            modelComplexity: 1,
            minDetectionConfidence: 0.5,
            minTrackingConfidence: 0.5
        });

        hands.onResults((results) => this.onResults(results));

        const camera = new Camera(this.videoElement, {
            onFrame: async () => {
                await hands.send({image: this.videoElement});
            },
            width: this.screenWidth,
            height: this.screenHeight
        });

        camera.start();
    }

    async onResults(results) {
        this.canvasCtx.save();
        this.canvasCtx.clearRect(0, 0, this.canvasElement.width, this.canvasElement.height);
        this.canvasCtx.drawImage(results.image, 0, 0, this.canvasElement.width, this.canvasElement.height);

        if (results.multiHandLandmarks) {
            for (const landmarks of results.multiHandLandmarks) {
                drawLandmarks(this.canvasCtx, landmarks, {color: '#00FF00', lineWidth: 2, radius: 3});
                drawConnectors(this.canvasCtx, landmarks, HAND_CONNECTIONS, {color: '#00FF00', lineWidth: 2});
            }
        }

        // Process gestures and update visuals
        const activeNotes = await this.gestureDetector.processGestures(results);
        this.visualInterface.update(activeNotes);

        this.canvasCtx.restore();
    }
}

// Initialize the application
document.addEventListener('DOMContentLoaded', () => {
    new AirInstrumentsApp();
});