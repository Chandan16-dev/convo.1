const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

// root route
app.get("/", (req, res) => {
  res.sendFile(__dirname + "/public/index.html");
});

let waitingQueue = [];
let activeRooms = new Map();

// handle connection
io.on("connection", (socket) => {
  console.log("✅ User connected:", socket.id);

  // update online count
  io.emit("online", io.engine.clientsCount);

  // pairing logic
  if (waitingQueue.length > 0) {
    const partner = waitingQueue.shift();
    const partnerSocket = io.sockets.sockets.get(partner.id);

    if (partnerSocket) {
      const roomId = socket.id + "#" + partner.id;
      activeRooms.set(roomId, [socket.id, partner.id]);

      socket.join(roomId);
      partnerSocket.join(roomId);

      socket.emit("joined", { roomId, partner: partner.id });
      partnerSocket.emit("joined", { roomId, partner: socket.id });
    }
  } else {
    waitingQueue.push(socket);
    socket.emit("waiting");
  }

  // messages
  socket.on("chatMessage", ({ roomId, msg }) => {
    io.to(roomId).emit("chatMessage", { sender: socket.id, msg });
  });

  // typing
  socket.on("typing", ({ roomId }) => {
    socket.to(roomId).emit("typing", { sender: socket.id });
  });

  // skip
  socket.on("skip", ({ roomId }) => {
    leaveRoom(socket, roomId, true);
  });

  // disconnect
  socket.on("disconnect", () => {
    console.log("❌ Disconnected:", socket.id);

    waitingQueue = waitingQueue.filter((s) => s.id !== socket.id);

    for (let [roomId, participants] of activeRooms.entries()) {
      if (participants.includes(socket.id)) {
        leaveRoom(socket, roomId, false);
        break;
      }
    }

    io.emit("online", io.engine.clientsCount);
  });
});

// helper function
function leaveRoom(leaver, roomId, skipped) {
  const participants = activeRooms.get(roomId);
  if (!participants) return;

  const otherId = participants.find((id) => id !== leaver.id);
  const otherSocket = io.sockets.sockets.get(otherId);

  if (otherSocket) {
    otherSocket.leave(roomId);

    if (skipped) {
      waitingQueue.push(otherSocket);
      otherSocket.emit("waiting");
    } else {
      otherSocket.emit("partner_left");
    }
  }

  activeRooms.delete(roomId);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
