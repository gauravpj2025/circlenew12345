
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import L from "leaflet";

// Fix default marker icon issue in React + Vite
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

const customIcon = new L.Icon({
    iconUrl: markerIcon,
    shadowUrl: markerShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    shadowSize: [41, 41]
});

function MapView({ latitude, longitude }) {

    if (
        typeof latitude !== "number" ||
        typeof longitude !== "number"
    ) {
        return <p>Location unavailable</p>;
    }

    return (
        <MapContainer
            center={[latitude, longitude]}
            zoom={15}
            style={{ height: "400px", width:"100%" }}
        >

            <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            <Marker
                position={[latitude, longitude]}
                icon={customIcon}
            >
                <Popup>
                    Emergency Location
                </Popup>
            </Marker>

        </MapContainer>
    );
}

export default MapView;
