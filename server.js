const http = require('http');
const fs = require('fs');
const path = require('path');
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const { WebSocketServer } = require('ws');

// Configuration
const HTTP_PORT = 3000;
const ARDUINO_PORT = 'COM3'; // Change this to match your Arduino port if needed

// Create unified HTTP server
const server = http.createServer((req, res) => {
    // Resolve URL to local file path
    let reqPath = req.url === '/' ? '/index.html' : req.url;
    // Prevent directory traversal attacks
    reqPath = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
    const filePath = path.join(__dirname, reqPath);

    const extname = String(path.extname(filePath)).toLowerCase();
    const mimeTypes = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.glb': 'model/gltf-binary',
        '.gltf': 'model/gltf+json',
        '.png': 'image/png',
        '.jpg': 'image/jpg',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml'
    };

    const contentType = mimeTypes[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end('<h1>404 File Not Found</h1>', 'utf-8');
            } else {
                res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(`<h1>500 Internal Server Error</h1><p>${error.code}</p>`, 'utf-8');
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

// Create WebSocket server attached to the HTTP server
const wss = new WebSocketServer({ server });

console.log("--------------------------------------------------");
console.log("🌌 Neural Interface Server Initializing...");
console.log(`🌐 Web interface available at: http://localhost:${HTTP_PORT}`);
console.log("--------------------------------------------------");

// Helper function to send messages to all open browser tabs
function broadcast(message) {
    wss.clients.forEach((client) => {
        if (client.readyState === 1) { // OPEN
            client.send(message);
        }
    });
}

// Keep track of connection status to send to new clients
let isArduinoConnected = false;
let lastArduinoData = null;

wss.on('connection', (ws) => {
    console.log("🔌 Browser tab connected via WebSocket");
    
    // Send current connection status to newly connected client
    ws.send(isArduinoConnected ? "STATUS:CONNECTED" : "STATUS:DISCONNECTED");
    if (lastArduinoData) {
        ws.send(lastArduinoData);
    }

    // Support receiving simulation messages from client UI to broadcast
    ws.on('message', (message) => {
        const msgStr = message.toString();
        // If it's a simulated sensor trigger, broadcast it to all tabs
        if (msgStr.startsWith('{') || msgStr === "CONNECTED" || msgStr === "DISCONNECTED") {
            broadcast(msgStr);
        }
    });
});

// Function to handle the Arduino connection and auto-reconnect
function connectArduino() {
    console.log(`🔌 Searching for Arduino on ${ARDUINO_PORT}...`);
    
    const port = new SerialPort({ path: ARDUINO_PORT, baudRate: 9600 }, (err) => {
        if (err) {
            if (isArduinoConnected) {
                isArduinoConnected = false;
                broadcast("STATUS:DISCONNECTED");
            }
            console.log(`⚠️ Arduino not found on ${ARDUINO_PORT}. Rechecking in 4 seconds... (Simulation Mode Active)`);
            setTimeout(connectArduino, 4000);
            return;
        }
    });

    // When successfully opened
    port.on('open', () => {
        isArduinoConnected = true;
        console.log(`✅ Arduino successfully connected on ${ARDUINO_PORT}!`);
        broadcast("STATUS:CONNECTED");
    });

    const parser = port.pipe(new ReadlineParser({ delimiter: '\r\n' }));

    // When data arrives, send it to the web
    parser.on('data', (data) => {
        lastArduinoData = data;
        broadcast(data);
    });

    // When the USB cable is pulled
    port.on('close', () => {
        isArduinoConnected = false;
        console.log("❌ Arduino disconnected from port. Reconnecting...");
        broadcast("STATUS:DISCONNECTED");
        setTimeout(connectArduino, 4000);
    });

    // Handle unexpected serial errors
    port.on('error', (err) => {
        console.log('Serial Error: ', err.message);
        isArduinoConnected = false;
        broadcast("STATUS:DISCONNECTED");
    });
}

// Start HTTP & WebSocket server
server.listen(HTTP_PORT, () => {
    console.log(`✅ HTTP & WebSocket Server successfully bound to port ${HTTP_PORT}`);
    // Start trying to connect to the physical Arduino
    connectArduino();
});