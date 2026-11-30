
import { useState } from "react";
import axios from "axios";

function LocationTest() {
    const [message, setMessage] = useState("");

    const getLocation = () => {

        if (!navigator.geolocation) {
            setMessage("Geolocation is not supported");
            return;
        }

        setMessage("Fetching location...");

        navigator.geolocation.getCurrentPosition(
            async (position) => {

                const latitude = position.coords.latitude;
                const longitude = position.coords.longitude;

                try {
                    const token = localStorage.getItem("token");

                    const response = await axios.put(
                        "http://localhost:5000/api/sos/location",
                        {
                            latitude,
                            longitude
                        },
                        {
                            headers: {
                                Authorization: `Bearer ${token}`
                            }
                        }
                    );

                    setMessage(response.data.message);

                } catch (error) {
                    setMessage(
                        error.response?.data?.message ||
                        "Backend connection failed"
                    );
                }
            },

            (error) => {
                setMessage("Location permission denied or unavailable");
            }
        );
    };

    return (
        <div>
            <h2>Location Test</h2>

            <button onClick={getLocation}>
                Get My Location
            </button>

            <p>{message}</p>
        </div>
    );
}

export default LocationTest;
