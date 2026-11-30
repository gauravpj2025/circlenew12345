import axios from "axios";

const API = axios.create({
    baseURL: "http://172.16.112.112:5000/api"
});

export default API;