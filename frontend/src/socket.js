import { io } from "socket.io-client";

export const connectSocket = (token) => {
    return io("http://172.16.112.112:5000", {
        auth: { token }
    });
};